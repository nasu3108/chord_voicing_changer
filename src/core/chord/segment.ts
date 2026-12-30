import type { Note, Segment, Song } from '../types';
import { isBlank, pc } from '../types';
import { identify } from './identify';
import { sameChord } from './qualities';

export interface SegmentOptions {
  /** この幅(拍)以内のずれは、同時に弾いたものとみなす */
  onsetToleranceBeats: number;
  /** これより短い区間(拍)は、前後とまとめる */
  minLengthBeats: number;
  /** 同じコードでも、最高音がこれ以上(半音)動いたら分ける */
  registerJump: number;
}
export const DEFAULT_SEGMENT_OPTIONS: SegmentOptions = {
  onsetToleranceBeats: 1 / 8, minLengthBeats: 1 / 4, registerJump: 5,
};

interface Slice { start: number; end: number; notes: Note[] }

const pcsOf = (s: Slice) => new Set(s.notes.map((n) => pc(n.midi)));
const low = (s: Slice) => Math.min(...s.notes.map((n) => n.midi));
const top = (s: Slice) => Math.max(...s.notes.map((n) => n.midi));
const isSubset = (a: Set<number>, b: Set<number>) => [...a].every((x) => b.has(x));

/** [start, end) で鳴っているとみなすノート。頭で弾いた音と、半分以上重なる音を数える */
export function notesIn(notes: Note[], start: number, end: number, tolerance: number): Note[] {
  return notes.filter((n) => {
    if (n.start >= end || n.end <= start) return false;
    if (n.start >= start && n.start <= start + tolerance) return true;
    return Math.min(n.end, end) - Math.max(n.start, start) >= (end - start) / 2;
  });
}

function slice(notes: Note[], tolerance: number): Slice[] {
  const starts: number[] = [];
  for (const n of notes) if (!starts.length || n.start - starts.at(-1)! > tolerance) starts.push(n.start);
  const last = notes.reduce((m, n) => Math.max(m, n.end), 0);
  return starts.map((start, i) => {
    const end = starts[i + 1] ?? last;
    return { start, end, notes: notesIn(notes, start, end, tolerance) };
  });
}

/** 短すぎる区間をなくす。和音をばらして弾き始めた部分は次へ、それ以外は前へまとめる */
function absorbShort(slices: Slice[], minLength: number): Slice[] {
  const out: Slice[] = [];
  // 前から取り込んで伸びた分は数えず、元の長さで短いかどうかを決める
  const lengths = slices.map((s) => s.end - s.start);
  for (let i = 0; i < slices.length; i++) {
    const s = slices[i];
    const next = slices[i + 1];
    if (lengths[i] >= minLength || (!next && !out.length)) { out.push(s); continue; }
    if (next && (isSubset(pcsOf(s), pcsOf(next)) || !out.length)) {
      slices[i + 1] = { ...next, start: s.start };
    } else {
      out[out.length - 1] = { ...out.at(-1)!, end: s.end };
    }
  }
  return out;
}

function mergeSame(slices: Slice[], registerJump: number): Slice[] {
  const out: Slice[] = [];
  for (const s of slices) {
    const prev = out.at(-1);
    if (prev) {
      const a = pcsOf(prev);
      const b = pcsOf(s);
      const sameSet = a.size === b.size && isSubset(b, a) && pc(low(prev)) === pc(low(s));
      if (sameSet && Math.abs(top(prev) - top(s)) < registerJump) { prev.end = s.end; continue; }
      // 和音の一部だけの弾き直しは、前のコードの続き
      if (b.size <= 2 && a.size >= 3 && isSubset(b, a)) { prev.end = s.end; continue; }
      // ベースだけ先に弾いた場合は、後ろの和音の始まりとみなす
      if (a.size === 1 && b.size >= 3 && pc(low(prev)) === pc(low(s))) {
        out[out.length - 1] = { ...s, start: prev.start, notes: [...prev.notes, ...s.notes.filter((n) => !prev.notes.includes(n))] };
        continue;
      }
    }
    out.push({ ...s });
  }
  return out;
}

let counter = 0;
export const newSegmentId = () => `s${Date.now().toString(36)}${(counter++).toString(36)}`;

export function makeSegment(start: number, end: number, notes: Note[]): Segment {
  const { candidates, chosen } = identify(notes.map((n) => n.midi));
  return {
    id: newSegmentId(), start, end, sourceNotes: notes, candidates, chosen, edited: false,
    sourceEnd: Math.min(end, Math.max(start + 1, ...notes.map((n) => n.end))),
  };
}

export function selectedNotes(song: Song, trackIds: string[]): Note[] {
  return song.tracks.filter((t) => trackIds.includes(t.id)).flatMap((t) => t.notes)
    .sort((a, b) => a.start - b.start || a.midi - b.midi);
}

export function analyze(song: Song, trackIds: string[], options = DEFAULT_SEGMENT_OPTIONS): Segment[] {
  const notes = selectedNotes(song, trackIds);
  if (!notes.length) return [];
  const tol = options.onsetToleranceBeats * song.ppq;
  const slices = mergeSame(absorbShort(slice(notes, tol), options.minLengthBeats * song.ppq), options.registerJump);
  return slices.map((s) => {
    const seg = makeSegment(s.start, s.end, s.notes);
    // 弾き直しをまとめた区間では、最後に弾いた音の終わりまで鳴っているとみなす
    seg.sourceEnd = Math.min(s.end, notes.reduce((m, n) => (n.start < s.end && n.end > s.start ? Math.max(m, n.end) : m), s.start + 1));
    return seg;
  });
}

/** 弾き直しや短い区間をまとめず、発音 1 回を 1 つの区間にする */
export function analyzeOnsets(song: Song, trackIds: string[], options = DEFAULT_SEGMENT_OPTIONS): Segment[] {
  return slice(selectedNotes(song, trackIds), options.onsetToleranceBeats * song.ppq)
    .map((s) => makeSegment(s.start, s.end, s.notes));
}

/** 解析し直した結果に、手で直した区間(keep)を優先して重ねる */
export function mergeAnalysis(fresh: Segment[], keep: Segment[]): Segment[] {
  const kept = [...keep].sort((a, b) => a.start - b.start);
  let rest = fresh;
  for (const k of kept) {
    rest = rest.flatMap((s) => {
      if (s.end <= k.start || s.start >= k.end) return [s];
      const parts: Segment[] = [];
      if (s.start < k.start) parts.push({ ...s, end: k.start, sourceEnd: Math.min(s.sourceEnd, k.start) });
      if (s.end > k.end) parts.push({ ...s, id: newSegmentId(), start: k.end, sourceEnd: Math.max(s.sourceEnd, k.end + 1) });
      return parts;
    });
  }
  return [...rest, ...kept].sort((a, b) => a.start - b.start);
}

// ---- 手直しの操作 ----

export function splitSegment(segments: Segment[], id: string, at: number, notes: Note[], tolerance: number): Segment[] {
  return segments.flatMap((s) => {
    if (s.id !== id || at <= s.start || at >= s.end) return [s];
    const half = (a: number, b: number, sid: string): Segment => {
      const own = notesIn(notes, a, b, tolerance);
      const made = makeSegment(a, b, own.length ? own : s.sourceNotes);
      // 同じ音が続くだけなら、直したコード名を引き継ぐ
      const chosen = !made.chosen || sameChord(made.chosen, s.candidates[0]) ? s.chosen : made.chosen;
      return { ...made, id: sid, chosen, edited: true, ...(s.blank && { blank: true, sourceEnd: b }) };
    };
    return [half(s.start, at, s.id), half(at, s.end, newSegmentId())];
  });
}

export function mergeWithNext(segments: Segment[], id: string): Segment[] {
  const i = segments.findIndex((s) => s.id === id);
  if (i < 0 || i + 1 >= segments.length) return segments;
  const [a, b] = [segments[i], segments[i + 1]];
  // 空白につなげるときは、コードのある方の内容を残す
  if (isBlank(a) && !isBlank(b)) return [...segments.slice(0, i), { ...b, start: a.start, edited: true }, ...segments.slice(i + 2)];
  return [...segments.slice(0, i), { ...a, end: b.end, sourceEnd: b.sourceEnd, edited: true }, ...segments.slice(i + 2)];
}

/** 開始位置を動かす。前の区間の終わりも合わせて動かし、すき間や重なりを作らない */
export function moveStart(segments: Segment[], id: string, start: number): Segment[] {
  const i = segments.findIndex((s) => s.id === id);
  if (i < 0) return segments;
  const min = i > 0 ? segments[i - 1].start + 1 : 0;
  const at = Math.round(Math.min(segments[i].end - 1, Math.max(min, start)));
  return segments.map((s, k) => {
    if (k === i) return { ...s, start: at, sourceEnd: Math.max(s.sourceEnd, at + 1), edited: true };
    if (k === i - 1) return { ...s, end: at, sourceEnd: Math.min(s.sourceEnd, at), edited: true };
    return s;
  });
}
