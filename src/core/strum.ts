import type { GuitarConfig, Note, OutputProfile, Segment, Song, Voicing } from './types';
import { listBars, secondsToTicks, ticksToSeconds } from './timeline';
import { isPlayable, outputShift } from './voicing/range';

/** S = ストラム、M = ミュート、= は前の音を伸ばす、- は無音 */
export type StrumSymbol = 'S' | 'M' | '=' | '-';
export type StrokeDir = 'down' | 'up';
export interface StrumStep { symbol: StrumSymbol; accent: boolean; dir: StrokeDir }
export interface StrumPattern { id: string; name: string; steps: StrumStep[] }
/** この範囲を、このストラムで弾く。anchor のある小節の頭がパターンの頭になる */
export interface StrumRange { start: number; end: number; patternId: string; anchor: number }

export const STEPS_PER_BAR = 16;
export const PATTERN_BARS = 2;
export const PATTERN_STEPS = STEPS_PER_BAR * PATTERN_BARS;
export const STRUM_SYMBOLS: StrumSymbol[] = ['-', 'S', 'M', '='];
export const isStroke = (s: StrumSymbol) => s === 'S' || s === 'M';

/** 手を振り続けたときの向き。unit は交互に振る細かさ(8 分か 16 分) */
export const naturalDir = (step: number, unit: 8 | 16): StrokeDir => (Math.floor(step / (unit === 8 ? 2 : 1)) % 2 ? 'up' : 'down');

/** 「S>」のように書いた文字列からパターンを作る。向きは交互に付け、d / u で書いたものは優先する */
export function parseStrum(text: string, unit: 8 | 16): StrumStep[] {
  const out: StrumStep[] = [];
  for (const c of text) {
    const last = out.at(-1);
    if (c === '>') last!.accent = true;
    else if (c === 'd' || c === 'u') last!.dir = c === 'd' ? 'down' : 'up';
    else out.push({ symbol: c as StrumSymbol, accent: false, dir: naturalDir(out.length, unit) });
  }
  return out;
}

export interface StrumOutput {
  /** 隣の弦との時間差(ミリ秒) */
  spreadMs: number;
  /** アップで鳴らす弦の数(高い方から)。6 は全部 */
  upStrings: number;
  velocity: 'source' | number;
  /** アクセントで足す強さ */
  accent: number;
  /** ストラムを決めていないコード: 1 回鳴らして伸ばすか、鳴らさないか */
  unset: 'hold' | 'silent';
  /** コードが変わる直前に弾いて伸ばす音は、次のコードで弾く */
  anticipate: boolean;
  /** 奏法を切り替えるキー。null は出さない */
  openKey: number | null;
  muteKey: number | null;
}
/** キーは、Session Guitarist の Melody 用の音源(C1 = Open、C#1 = Muted)に合わせた */
export const DEFAULT_STRUM_OUTPUT: StrumOutput = {
  spreadMs: 10, upStrings: 6, velocity: 'source', accent: 22, unset: 'hold', anticipate: true, openKey: 36, muteKey: 37,
};
export const STRUM_TRACK_NAME = 'Guitar Strum';

// ---- 範囲 ----

export const strumAt = (ranges: StrumRange[], tick: number) => ranges.find((r) => r.start <= tick && tick < r.end);

/** [start, end) のストラムを決める。null は解除。範囲どうしは重ならない */
export function applyStrum(ranges: StrumRange[], start: number, end: number, patternId: string | null, anchor = start): StrumRange[] {
  if (end <= start) return ranges;
  const rest = ranges.flatMap((r) => [
    { ...r, end: Math.min(r.end, start) }, { ...r, start: Math.max(r.start, end) },
  ]).filter((r) => r.end > r.start);
  return [...rest, ...(patternId ? [{ start, end, patternId, anchor }] : [])].sort((a, b) => a.start - b.start);
}
export function resizeStrum(ranges: StrumRange[], index: number, start: number, end: number): StrumRange[] {
  const r = ranges[index];
  if (!r || end <= start) return ranges;
  return applyStrum(ranges.filter((x) => x !== r), start, end, r.patternId, start === r.start ? r.anchor : start);
}

// ---- 発音の並び ----

export interface Stroke { start: number; end: number; muted: boolean; accent: boolean; dir: StrokeDir; segment: number }
type Meter = Pick<Song, 'ppq' | 'timeSigs'>;

/** 範囲の中のストロークを、曲の位置に並べる。どのコードを弾くかも決める */
export function strokesIn(song: Meter, segments: Segment[], range: StrumRange, steps: StrumStep[], anticipate: boolean): Stroke[] {
  const unit = song.ppq / 4;
  // コードの始まりが拍から少しずれていても、同じマスとみなす
  const slack = unit / 2;
  const bars = listBars(song, range.end + slack);
  const first = Math.max(0, bars.findLastIndex((b) => b.start <= range.anchor + slack));
  const cells: { tick: number; step: StrumStep }[] = [];
  bars.slice(first).forEach((bar, i) => {
    for (let k = 0; bar.start + k * unit < bar.end - 0.5; k++) {
      const tick = Math.round(bar.start + k * unit);
      if (tick < range.start - slack || tick >= range.end - slack) continue;
      cells.push({ tick, step: steps[(i % PATTERN_BARS) * STEPS_PER_BAR + (k % STEPS_PER_BAR)] });
    }
  });
  return cells.flatMap(({ tick, step }, i): Stroke[] => {
    if (!isStroke(step.symbol)) return [];
    let end = cells.slice(i + 1).find((c) => c.step.symbol !== '=')?.tick ?? range.end;
    let segment = segments.findIndex((s) => s.start <= tick + slack && tick + slack < s.end);
    if (segment < 0) return [];
    const chordEnd = segments[segment].end;
    if (end > chordEnd + slack) {
      // 食って入る(次のコードを先に弾いて伸ばす)形
      if (anticipate && step.symbol === 'S' && chordEnd - tick <= unit * 2 + slack && segments[segment + 1]?.chosen) segment++;
      end = Math.min(end, segments[segment].end);
    }
    return [{ start: tick, end, muted: step.symbol === 'M', accent: step.accent, dir: step.dir, segment }];
  });
}

/** その位置が、パターンの何マス目か。再生中の表示に使う */
export function stepAt(song: Meter, range: StrumRange, tick: number): number {
  const bars = listBars(song, tick + 1);
  const at = (t: number) => Math.max(0, bars.findLastIndex((b) => b.start <= t));
  const bar = at(tick);
  const first = at(range.anchor + song.ppq / 8);
  return ((bar - first) % PATTERN_BARS) * STEPS_PER_BAR + (Math.floor((tick - bars[bar].start) / (song.ppq / 4)) % STEPS_PER_BAR);
}

/** 6 弦から 1 弦の順に、実際に出力してよい音 */
export function stringNotes(v: Voicing, config: GuitarConfig, p: OutputProfile): number[] {
  const out = v.frets.flatMap((f, s) => (f === null ? [] : [config.openNotes[s] + config.capo + f])).filter((n) => isPlayable(n, p));
  // 同じ高さを 2 本の弦で鳴らす形は、MIDI では 1 つの音にしかならない
  return out.filter((n, i) => out.indexOf(n) === i);
}

export interface StrumNote extends Note { muted: boolean }
export interface StrumResult {
  /** 弦の音。高さは、音源に送る高さ */
  notes: StrumNote[];
  keys: Note[];
}
export interface StrumInput {
  song: Pick<Song, 'ppq' | 'timeSigs' | 'tempos'>;
  segments: Segment[];
  voicings: (Voicing | null)[];
  ranges: StrumRange[];
  patterns: StrumPattern[];
  config: GuitarConfig;
  profile: OutputProfile;
  output: StrumOutput;
}

/** 選んだ押さえ方とストラムから、弦ごとに少しずつずらしたノートを作る */
export function toStrumNotes({ song, segments, voicings, ranges, patterns, config, profile, output: o }: StrumInput): StrumResult {
  const unit = song.ppq / 4;
  const gap = Math.max(1, Math.round(song.ppq / 48));
  const shift = outputShift(profile);
  const strokes = ranges.flatMap((r) => {
    const steps = patterns.find((p) => p.id === r.patternId)?.steps;
    return steps ? strokesIn(song, segments, r, steps, o.anticipate) : [];
  });
  if (o.unset === 'hold') {
    segments.forEach((s, i) => {
      const covered = strumAt(ranges, s.start);
      if (!covered) strokes.push({ start: s.start, end: Math.min(s.end, ranges.find((r) => r.start > s.start)?.start ?? s.end), muted: false, accent: false, dir: 'down', segment: i });
    });
  }
  const played = strokes.filter((s) => voicings[s.segment]).sort((a, b) => a.start - b.start)
    .filter((s, i, all) => !i || s.start > all[i - 1].start);

  const notes: StrumNote[] = [];
  const keys: Note[] = [];
  let ringing: StrumNote[] = [];
  let lastOnset = -1;
  played.forEach((s, i) => {
    const next = played[i + 1]?.start ?? Infinity;
    let midis = stringNotes(voicings[s.segment]!, config, profile);
    if (s.dir === 'up') midis = midis.slice(-Math.max(1, o.upStrings)).reverse();
    if (!midis.length) return;

    // 鳴っている音を止める。弾かない弦は、同じコードでストラムが続く間だけ伸ばす
    const before = played[i - 1];
    const same = before && before.segment === s.segment && before.end >= s.start - 1 && !s.muted;
    const kept: StrumNote[] = [];
    for (const n of ringing) {
      if (same && !n.muted && !midis.includes(n.midi - shift)) { n.end = Math.max(n.end, s.end - gap); kept.push(n); }
      else if (n.end > s.start - gap) n.end = Math.max(n.start + 1, s.start - gap);
    }

    const key = s.muted ? o.muteKey : o.openKey;
    if (key !== null && keys.at(-1)?.midi !== key) {
      // 弾くより少し前に切り替える。前のストロークの途中には入れない
      const at = Math.max(0, lastOnset + 1, s.start - gap * 2);
      if (keys.length) keys.at(-1)!.end = Math.max(keys.at(-1)!.start + 1, at - 1);
      keys.push({ midi: key, start: Math.min(at, s.start), end: s.end, velocity: 100 });
    }
    if (keys.length && key !== null) keys.at(-1)!.end = Math.max(keys.at(-1)!.end, s.end);

    const from = segments[s.segment].sourceNotes;
    const average = from.reduce((a, n) => a + n.velocity, 0) / Math.max(1, from.length) || 80;
    const base = o.velocity === 'source' ? average : o.velocity;
    const velocity = Math.max(1, Math.min(127, Math.round(base + (s.accent ? o.accent : 0))));
    // 速い曲では、次のストロークまでに弾き終わるように詰める
    const perString = secondsToTicks(song, ticksToSeconds(song, s.start) + o.spreadMs / 1000) - s.start;
    const room = (Math.min(next, s.start + unit * 4) - s.start) * 0.5;
    const delta = Math.max(1, Math.min(perString, room / Math.max(1, midis.length - 1)));
    const stop = s.muted ? Math.min(s.end - gap, s.start + unit * 0.6) : s.end - gap;
    const made = midis.map((n, k): StrumNote => {
      const start = s.start + (k ? Math.max(k, Math.round(k * delta)) : 0);
      return { midi: n + shift, start, end: Math.max(start + 1, Math.round(s.muted ? stop + k * delta : stop)), velocity, muted: s.muted };
    });
    lastOnset = made.at(-1)!.start;
    notes.push(...made);
    ringing = [...kept, ...made];
  });
  return { notes, keys };
}

// ---- ひな形(自作) ----

export const STRUM_PRESETS: { name: string; steps: StrumStep[] }[] = [
  { name: '8 ビート', steps: parseStrum('S>===S=S===S=S=S='.repeat(2), 8) },
  { name: '8 分ダウン', steps: parseStrum('S>=S=S=S=S>=S=S=S='.repeat(2), 8).map((s) => ({ ...s, dir: 'down' as const })) },
  { name: '16 ビート カッティング', steps: parseStrum('S>=MSM-S>MM-SMS>-MS'.repeat(2), 16) },
  { name: '4 分で伸ばす', steps: parseStrum('S>===S===S>===S==='.repeat(2), 8) },
];
export const EMPTY_STEPS = (): StrumStep[] => Array.from({ length: PATTERN_STEPS }, (_, i) => ({ symbol: '-' as const, accent: false, dir: naturalDir(i, 8) }));
