import type { ChordName, Note, Segment, Song, StyleRange, VoicingSettings } from '../core/types';
import { DEFAULT_VOICING_SETTINGS } from '../core/types';
import {
  DEFAULT_SEGMENT_OPTIONS, analyze, mergeAnalysis, mergeWithNext, moveStart, selectedNotes, splitSegment,
  type SegmentOptions,
} from '../core/chord/segment';
import { sameChord } from '../core/chord/qualities';
import { mergeSong } from '../core/merge';
import {
  DEFAULT_STRUM_OUTPUT, applyStrum, resizeStrum, type StrumOutput, type StrumPattern, type StrumRange, type StrumStep,
} from '../core/strum';
import { insertBlank, placeNotes, removeBlank, rescaleSong } from '../core/structure';
import { DEFAULT_OUTPUT, type OutputSettings } from '../core/convert';
import type { Pin, Pins } from '../core/engine';
import { defaultTrackIds } from '../core/midi/read';
import { analyzeOurs, isOurs, outputFor, undoShift } from '../core/reimport';
import { applyStyle, clearStyle, resizeStyle, styleAt } from '../core/style/ranges';
import { formatFrets } from '../core/voicing/basicShapes';
import type { Spelling } from '../core/noteName';
import { matchVoicing, techniqueOf, type Match } from '../core/voicing/match';

/** 保存と「元に戻す」の単位 */
export interface Project {
  song: Song;
  trackIds: string[];
  segments: Segment[];
  styleRanges: StyleRange[];
  pins: Pins;
  voicing: VoicingSettings;
  output: OutputSettings;
  analysis: SegmentOptions;
  spelling: 'auto' | Spelling;
  strums: StrumPattern[];
  strumRanges: StrumRange[];
  strumOutput: StrumOutput;
}
export interface State {
  project: Project | null;
  past: Project[];
  future: Project[];
  /** 選んでいるコードの範囲(番号)。1 つだけなら from と to が同じ */
  selection: { from: number; to: number };
  notice: string | null;
}
export const INITIAL: State = { project: null, past: [], future: [], selection: { from: 0, to: 0 }, notice: null };

export type Action =
  | { type: 'load'; song: Song }
  | { type: 'restore'; project: Project; notice?: string }
  | { type: 'notice'; text: string | null }
  | { type: 'close' }
  | { type: 'select'; from: number; to?: number }
  | { type: 'tracks'; ids: string[] }
  | { type: 'analysis'; patch: Partial<SegmentOptions> }
  | { type: 'resetAnalysis' }
  | { type: 'voicing'; patch: Partial<VoicingSettings> }
  | { type: 'profile'; patch: Partial<VoicingSettings['profile']> }
  | { type: 'output'; patch: Partial<OutputSettings> }
  | { type: 'spelling'; value: Project['spelling'] }
  | { type: 'style'; patch: Partial<Pick<StyleRange, 'technique' | 'guitar'>> }
  | { type: 'clearStyle'; index: number }
  | { type: 'resizeStyle'; index: number; start: number; end: number }
  | { type: 'merge-midi'; song: Song; mode: 'whole' | 'part' }
  | { type: 'insertBlank'; at: number; length: number }
  | { type: 'removeBlank'; id: string }
  | { type: 'addStrum'; pattern: StrumPattern }
  | { type: 'editStrum'; id: string; patch: { name?: string; steps?: StrumStep[] } }
  | { type: 'deleteStrum'; id: string }
  | { type: 'strum'; patternId: string | null }
  | { type: 'resizeStrum'; index: number; start: number; end: number }
  | { type: 'clearStrum'; index: number }
  | { type: 'strumOutput'; patch: Partial<StrumOutput> }
  | { type: 'pinSource' }
  | { type: 'unpinAll' }
  | { type: 'pin'; id: string; pin: Pin | null }
  | { type: 'rename'; id: string; chord: ChordName | null }
  | { type: 'split'; id: string; at: number }
  | { type: 'merge'; id: string }
  | { type: 'moveStart'; id: string; start: number }
  | { type: 'undo' } | { type: 'redo' };

const HISTORY = 50;

/** 使うトラックが、このツールで書き出したものだけか */
const usesOurs = (p: Pick<Project, 'song' | 'trackIds'>) =>
  p.trackIds.length > 0 && p.trackIds.every((id) => p.song.tracks.some((t) => t.id === id && isOurs(t)));
const analyzeProject = (p: Pick<Project, 'song' | 'trackIds' | 'analysis'>) =>
  (usesOurs(p) ? analyzeOurs : analyze)(p.song, p.trackIds, p.analysis);

/** コード名が、元の音から読み取れるものか。別のコードに変えた区間では false */
function namesSource(seg: Segment): boolean {
  if (!seg.chosen || seg.candidates.some((c) => sameChord(c, seg.chosen))) return true;
  const special = techniqueOf([...new Set(seg.sourceNotes.map((n) => n.midi))].sort((a, b) => a - b));
  return !!special && sameChord(special.chord, seg.chosen);
}

/** まだ固定していないコードのうち、元の音の並びのまま押さえられるもの */
export function sourceMatches(p: Pick<Project, 'segments' | 'pins' | 'styleRanges' | 'voicing'>): { seg: Segment; match: Match }[] {
  return p.segments.flatMap((seg) => {
    const match = p.pins[seg.id] || !namesSource(seg) ? null : matchVoicing(seg.sourceNotes, seg.chosen, p.voicing);
    const wanted = styleAt(p.styleRanges, seg.start)?.technique ?? 'chord';
    // 奏法を選んである範囲では、その奏法の形だけを使う
    return match && (wanted === 'chord' || wanted === match.voicing.technique) ? [{ seg, match }] : [];
  });
}

/** 元の音の並びのまま押さえられるコードを、その形に固定する */
function pinSource(p: Project): Project {
  const found = new Map(sourceMatches(p).map((x) => [x.seg.id, x.match]));
  if (!found.size) return p;
  const pins = { ...p.pins };
  let styleRanges = p.styleRanges;
  const segments = p.segments.map((seg) => {
    const m = found.get(seg.id);
    if (!m) return seg;
    const { technique, frets } = m.voicing;
    pins[seg.id] = { frets: formatFrets(frets), technique, fromSource: true };
    if (technique === 'chord') return seg;
    styleRanges = applyStyle(styleRanges, seg.start, seg.end, { technique });
    return seg.chosen ? seg : { ...seg, chosen: m.chord };
  });
  return { ...p, segments, pins, styleRanges };
}

export function newProject(input: Song, base?: Project | null): Project {
  const { song, shift } = undoShift(input);
  const trackIds = defaultTrackIds(song);
  const analysis = base?.analysis ?? DEFAULT_SEGMENT_OPTIONS;
  const segments = analyzeProject({ song, trackIds, analysis });
  const project: Project = {
    song, trackIds, analysis, segments, styleRanges: [], pins: {},
    voicing: base?.voicing ?? DEFAULT_VOICING_SETTINGS, output: base?.output ?? DEFAULT_OUTPUT, spelling: base?.spelling ?? 'auto',
    // ストラムは曲が変わっても使い回せるように引き継ぐ(範囲は曲ごと)
    strums: base?.strums ?? [], strumRanges: [], strumOutput: base?.strumOutput ?? DEFAULT_STRUM_OUTPUT,
  };
  if (!usesOurs(project)) return project;
  // 前に書き出した MIDI。押さえ方も、出力の高さや位置も、書き出したときのまま引き継ぐ
  const { voicing } = project;
  const lowNotePolicy = voicing.profile.lowNotePolicy === 'octaveUp' ? 'keepRoot' as const : voicing.profile.lowNotePolicy;
  return pinSource({
    ...project, output: outputFor(song, segments, project.output),
    voicing: { ...voicing, profile: { ...voicing.profile, lowNotePolicy, octaveShift: shift } },
  });
}

/** 手で直した区間と、形を固定した区間を残して解析し直す */
function reanalyze(p: Project): Project {
  const keep = p.segments.filter((s) => s.edited || s.blank || p.pins[s.id]);
  return { ...p, segments: mergeAnalysis(analyzeProject(p), keep) };
}
const without = (pins: Pins, id: string): Pins => Object.fromEntries(Object.entries(pins).filter(([k]) => k !== id));

/** 選んだコードの、曲の中での範囲(tick) */
export function selectionSpan(p: Project, sel: State['selection']): { start: number; end: number } {
  return { start: p.segments[sel.from]?.start ?? 0, end: p.segments[sel.to]?.end ?? 0 };
}

function edit(p: Project, a: Action, s: State): Project {
  switch (a.type) {
    case 'tracks': {
      // 元の音から読み取った形は、トラックを変えたら読み直す
      const pins = Object.fromEntries(Object.entries(p.pins).filter(([, pin]) => !pin.fromSource));
      const next = reanalyze({ ...p, trackIds: a.ids, pins });
      return usesOurs(next) ? pinSource(next) : next;
    }
    case 'removeBlank': return removeBlank(p, a.id);
    case 'addStrum': {
      const { start, end } = selectionSpan(p, s.selection);
      return { ...p, strums: [...p.strums, a.pattern], strumRanges: applyStrum(p.strumRanges, start, end, a.pattern.id) };
    }
    case 'editStrum': return { ...p, strums: p.strums.map((x) => (x.id === a.id ? { ...x, ...a.patch } : x)) };
    case 'deleteStrum': return { ...p, strums: p.strums.filter((x) => x.id !== a.id), strumRanges: p.strumRanges.filter((x) => x.patternId !== a.id) };
    case 'strum': {
      const { start, end } = selectionSpan(p, s.selection);
      return { ...p, strumRanges: applyStrum(p.strumRanges, start, end, a.patternId) };
    }
    case 'resizeStrum': return { ...p, strumRanges: resizeStrum(p.strumRanges, a.index, a.start, a.end) };
    case 'clearStrum': return { ...p, strumRanges: p.strumRanges.filter((_, i) => i !== a.index) };
    case 'strumOutput': return { ...p, strumOutput: { ...p.strumOutput, ...a.patch } };
    case 'pinSource': return pinSource(p);
    case 'unpinAll': return { ...p, pins: {} };
    case 'analysis': return reanalyze({ ...p, analysis: { ...p.analysis, ...a.patch } });
    case 'resetAnalysis': return { ...p, segments: mergeAnalysis(analyzeProject(p), p.segments.filter((x) => x.blank).map((x) => ({ ...x, chosen: null }))), pins: {} };
    case 'voicing': return { ...p, voicing: { ...p.voicing, ...a.patch } };
    case 'profile': return { ...p, voicing: { ...p.voicing, profile: { ...p.voicing.profile, ...a.patch } } };
    case 'output': return { ...p, output: { ...p.output, ...a.patch } };
    case 'spelling': return { ...p, spelling: a.value };
    case 'style': {
      const { start, end } = selectionSpan(p, s.selection);
      return { ...p, styleRanges: applyStyle(p.styleRanges, start, end, a.patch) };
    }
    case 'clearStyle': {
      const r = p.styleRanges[a.index];
      return r ? { ...p, styleRanges: clearStyle(p.styleRanges, r.start, r.end) } : p;
    }
    case 'resizeStyle': return { ...p, styleRanges: resizeStyle(p.styleRanges, a.index, a.start, a.end) };
    case 'pin': return { ...p, pins: a.pin ? { ...p.pins, [a.id]: a.pin } : without(p.pins, a.id) };
    case 'rename': return {
      ...p, pins: without(p.pins, a.id),
      segments: p.segments.map((x) => (x.id === a.id ? { ...x, chosen: a.chord, edited: true } : x)),
    };
    case 'split': {
      const notes = selectedNotes(p.song, p.trackIds);
      return { ...p, segments: splitSegment(p.segments, a.id, a.at, notes, p.analysis.onsetToleranceBeats * p.song.ppq) };
    }
    case 'merge': {
      const next = p.segments[p.segments.findIndex((x) => x.id === a.id) + 1];
      return { ...p, segments: mergeWithNext(p.segments, a.id), pins: next ? without(p.pins, next.id) : p.pins };
    }
    case 'moveStart': return moveSegment(p, a.id, a.start);
    default: return p;
  }
}

/** 区間の開始を動かすときは、そこに端がある奏法の範囲も一緒に動かす */
function moveSegment(p: Project, id: string, start: number): Project {
  const old = p.segments.find((x) => x.id === id);
  const segments = moveStart(p.segments, id, start);
  const now = segments.find((x) => x.id === id);
  if (!old || !now) return p;
  const move = (t: number) => (t === old.start ? now.start : t);
  return {
    ...p, segments,
    styleRanges: p.styleRanges.map((r) => ({ ...r, start: move(r.start), end: move(r.end) })).filter((r) => r.end > r.start),
    strumRanges: p.strumRanges.map((r) => ({ ...r, start: move(r.start), end: move(r.end), anchor: move(r.anchor) })).filter((r) => r.end > r.start),
  };
}

/**
 * コードの MIDI を追加で読み込む。
 * whole は曲全体を書き直した MIDI、part は選んだ位置に入れる一部分だけの MIDI
 */
function mergeMidi(p: Project, input: Song, mode: 'whole' | 'part', selection: State['selection']): { project: Project; notice: string } {
  const fresh = rescaleSong(undoShift(input).song, p.song.ppq);
  const names = p.song.tracks.filter((t) => p.trackIds.includes(t.id)).map((t) => t.name);
  const same = fresh.tracks.filter((t) => names.includes(t.name) && !t.isDrum).map((t) => t.id);
  const freshIds = same.length ? same : defaultTrackIds(fresh);
  const incoming = selectedNotes(fresh, freshIds);
  if (!incoming.length) return { project: p, notice: '読み込んだ MIDI に、コードの音が見つかりませんでした。曲はそのままです。' };

  let next: Pick<Project, 'song' | 'trackIds' | 'analysis'> = { song: { ...fresh, name: p.song.name }, trackIds: freshIds, analysis: p.analysis };
  let cut = 0;
  let current = p.segments;
  if (mode === 'part') {
    const target = p.segments[selection.from];
    if (!target) return { project: p, notice: '入れる位置のコードを選んでから読み込んでください。' };
    // 空白に入れるときは、続いている空白の終わりまでに収める
    let limit = Infinity;
    if (target.blank) {
      limit = target.end;
      for (let i = selection.from + 1; p.segments[i]?.blank; i++) limit = p.segments[i].end;
    }
    const placed = placeNotes(incoming, fresh, target.start, limit);
    cut = placed.cut;
    // 入れた長さのぶんだけ空白を減らし、残りは空白のままにする
    current = p.segments.flatMap((s) => {
      if (!s.blank || s.end <= target.start || s.start >= placed.end) return [s];
      return s.end > placed.end ? [{ ...s, start: placed.end }] : [];
    });
    const keepOut = (n: Note): Note[] => {
      if (n.start >= target.start && n.start < placed.end) return [];
      return [n.start < target.start && n.end > target.start ? { ...n, end: target.start } : n];
    };
    const [main] = p.trackIds;
    next = {
      ...next, trackIds: p.trackIds,
      song: {
        ...p.song, endTick: Math.max(p.song.endTick, placed.end),
        tracks: p.song.tracks.map((t) => (!p.trackIds.includes(t.id) ? t : {
          ...t, notes: [...t.notes.flatMap(keepOut), ...(t.id === main ? placed.notes : [])].sort((x, y) => x.start - y.start || x.midi - y.midi),
        })),
      },
    };
  }
  const { segments, styleRanges, strumRanges, kept, added, removed } = mergeSong({
    ...p, segments: current, before: analyzeProject(p), after: analyzeProject(next), notes: selectedNotes(next.song, next.trackIds), tolerance: p.song.ppq / 8,
  });
  const ids = new Set(segments.map((s) => s.id));
  const pins = Object.fromEntries(Object.entries(p.pins).filter(([id]) => ids.has(id)));
  const project = { ...p, ...next, segments, styleRanges, strumRanges, pins };
  return {
    project: usesOurs(project) ? pinSource(project) : project,
    notice: `MIDI を取り込みました。変わっていない ${kept} 個のコードは設定をそのまま残し、${added} 個を新しく入れました(一覧に「新」と出ます)。`
      + (removed ? `なくなったか変わったコードは ${removed} 個です。` : '') + (cut ? `⚠ 空白に入りきらない ${cut} 個の音は入れていません。` : ''),
  };
}

const clamp = (sel: State['selection'], count: number): State['selection'] => {
  const last = Math.max(0, count - 1);
  return { from: Math.min(last, Math.max(0, sel.from)), to: Math.min(last, Math.max(0, sel.to)) };
};

export function reducer(s: State, a: Action): State {
  switch (a.type) {
    case 'load': {
      const project = newProject(a.song, s.project);
      const kept = Object.keys(project.pins).length;
      const rest = project.segments.length - kept;
      const notice = !project.segments.length ? '解析に使えるコードが見つかりませんでした。トラックを選び直してください。'
        : kept ? `このツールで保存した MIDI なので、${kept} 個のコードを保存したときの押さえ方のまま開きました。${rest ? `残りの ${rest} 個は、当てはまる形がないため、おすすめの形にしています。` : ''}` : null;
      return { ...INITIAL, project, notice };
    }
    case 'restore': return { ...INITIAL, project: a.project, notice: a.notice ?? null };
    case 'close': return INITIAL;
    case 'notice': return { ...s, notice: a.text };
    case 'select': {
      const to = a.to ?? a.from;
      return { ...s, selection: clamp({ from: Math.min(a.from, to), to: Math.max(a.from, to) }, s.project?.segments.length ?? 0) };
    }
    case 'undo': {
      const project = s.past.at(-1);
      if (!project || !s.project) return s;
      return { ...s, project, past: s.past.slice(0, -1), future: [s.project, ...s.future], selection: clamp(s.selection, project.segments.length), notice: null };
    }
    case 'redo': {
      const [project, ...future] = s.future;
      if (!project || !s.project) return s;
      return { ...s, project, past: [...s.past, s.project], future, selection: clamp(s.selection, project.segments.length), notice: null };
    }
    case 'merge-midi': {
      if (!s.project) return s;
      const { project, notice } = mergeMidi(s.project, a.song, a.mode, s.selection);
      if (project === s.project) return { ...s, notice };
      return { ...s, project, past: [...s.past, s.project].slice(-HISTORY), future: [], selection: clamp(s.selection, project.segments.length), notice };
    }
    case 'insertBlank': {
      if (!s.project || a.length <= 0) return s;
      const { next, id } = insertBlank(s.project, a.at, a.length);
      const at = next.segments.findIndex((x) => x.id === id);
      return { ...s, project: next, past: [...s.past, s.project].slice(-HISTORY), future: [], selection: { from: at, to: at }, notice: null };
    }
    default: {
      if (!s.project) return s;
      const project = edit(s.project, a, s);
      if (project === s.project) return s;
      // 奏法が変わって使えなくなった固定は外し、そのことを知らせる
      const pins = Object.fromEntries(Object.entries(project.pins).filter(([id, pin]) => {
        const seg = project.segments.find((x) => x.id === id);
        return seg && (styleAt(project.styleRanges, seg.start)?.technique ?? 'chord') === pin.technique;
      }));
      const lost = Object.keys(project.pins).filter((id) => !pins[id] && project.segments.some((x) => x.id === id)).length;
      return {
        ...s, project: { ...project, pins }, past: [...s.past, s.project].slice(-HISTORY), future: [],
        selection: clamp(s.selection, project.segments.length),
        notice: lost ? `奏法を変えたので、${lost} 個のコードで押さえ方の固定を外しました。` : null,
      };
    }
  }
}
