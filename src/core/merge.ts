import type { Note, Segment, StyleRange } from './types';
import { mergeAnalysis } from './chord/segment';
import type { StrumRange } from './strum';

const pitches = (s: Segment) => [...new Set(s.sourceNotes.map((n) => n.midi))].sort((a, b) => a - b).join();

/**
 * 前の解析と新しい解析を、並び順を保ったまま突き合わせる。前の番号 → 新しい番号。
 * 同じ和音が何度も出てくる曲では、位置と長さが同じものを優先する
 */
export function alignSegments(before: Segment[], after: Segment[], tolerance: number): Map<number, number> {
  const a = before.map(pitches);
  const b = after.map(pitches);
  const near = (x: number, y: number) => Math.abs(x - y) <= tolerance;
  const score = (i: number, j: number) => (a[i] !== b[j] ? 0
    : 10 + (near(before[i].start, after[j].start) ? 3 : 0) + (near(before[i].end - before[i].start, after[j].end - after[j].start) ? 1 : 0));
  const best = Array.from({ length: a.length + 1 }, () => new Float64Array(b.length + 1));
  for (let i = a.length - 1; i >= 0; i--) {
    for (let j = b.length - 1; j >= 0; j--) {
      const s = score(i, j);
      best[i][j] = Math.max(best[i + 1][j], best[i][j + 1], s ? s + best[i + 1][j + 1] : 0);
    }
  }
  const out = new Map<number, number>();
  for (let i = 0, j = 0; i < a.length && j < b.length;) {
    const s = score(i, j);
    if (s && best[i][j] === s + best[i + 1][j + 1]) out.set(i++, j++);
    else if (best[i][j] === best[i + 1][j]) i++;
    else j++;
  }
  return out;
}

export interface MergeInput {
  segments: Segment[];
  styleRanges: StyleRange[];
  strumRanges: StrumRange[];
  /** 手直しを含まない、前の MIDI の解析 */
  before: Segment[];
  /** 新しい MIDI の解析と、その元のノート */
  after: Segment[];
  notes: Note[];
  /** 位置のずれをどこまで同じとみなすか(tick) */
  tolerance: number;
}
export interface MergeResult {
  segments: Segment[]; styleRanges: StyleRange[]; strumRanges: StrumRange[];
  kept: number; added: number; removed: number;
}

/** 新しい MIDI を取り込む。和音が変わっていない区間は、コード名・固定・奏法・ストラムをそのまま残す */
export function mergeSong({ segments, styleRanges, strumRanges, before, after, notes, tolerance }: MergeInput): MergeResult {
  const match = alignSegments(before, after, tolerance);
  const shiftOf = (i: number) => after[match.get(i)!].start - before[i].start;
  /** その位置より前で、最後に突き合わせのできた区間のずれ */
  const shiftAt = (tick: number): number => {
    let shift: number | null = null;
    for (const i of match.keys()) {
      if (before[i].start <= tick || shift === null) shift = shiftOf(i);
      if (before[i].start > tick) break;
    }
    return shift ?? 0;
  };

  const kept: Segment[] = [];
  let removed = 0;
  for (const s of segments) {
    const move = (by: number): Segment => ({
      ...s, isNew: undefined, start: s.start + by, end: s.end + by, sourceEnd: s.sourceEnd + by,
      sourceNotes: s.sourceNotes.map((n) => ({ ...n, start: n.start + by, end: n.end + by })),
    });
    if (s.blank) {
      const m = move(shiftAt(s.start));
      // 新しい MIDI に音が入ったら、空白の役目は終わり
      if (!notes.some((n) => n.start < m.end - tolerance && n.end > m.start + tolerance)) kept.push(m);
      else if (s.chosen) removed++;
      continue;
    }
    // 分けたりつなげたりした区間は、もとになった区間がすべて変わっていないときだけ残す
    const under = before.flatMap((f, i) => {
      const overlap = Math.min(f.end, s.end) - Math.max(f.start, s.start);
      return overlap > 0 && overlap >= Math.min(f.end - f.start, s.end - s.start) / 2 ? [i] : [];
    });
    if (!under.length || under.some((i) => !match.has(i) || shiftOf(i) !== shiftOf(under[0]))) { removed++; continue; }
    const [head, tail] = [under[0], under.at(-1)!];
    const [first, last] = [after[match.get(head)!], after[match.get(tail)!]];
    const m = move(shiftOf(head));
    if (s.end === before[tail].end) m.end = last.end;
    else if (s.end < before[tail].end) m.end = Math.min(m.end, last.end);
    if (m.end <= m.start) { removed++; continue; }
    if (under.length === 1 && s.start === before[head].start) {
      m.sourceNotes = first.sourceNotes;
      if (s.end === before[head].end) m.sourceEnd = first.sourceEnd;
    }
    m.sourceEnd = Math.min(m.end, Math.max(m.start + 1, m.sourceEnd));
    kept.push(m);
  }

  // 残した区間が、対応する新しい区間を過不足なく埋めるようにする
  kept.sort((a, b) => a.start - b.start);
  for (const j of match.values()) {
    const f = after[j];
    const own = kept.filter((k) => k.end > f.start && k.start < f.end);
    if (!own.length) continue;
    if (own[0].start > f.start) own[0].start = f.start;
    const last = own.at(-1)!;
    if (last.end < f.end && !last.blank) last.end = f.end;
  }
  const clean = kept.flatMap((k, i) => {
    const end = Math.min(k.end, kept[i + 1]?.start ?? Infinity);
    return end > k.start ? [{ ...k, end, sourceEnd: Math.min(k.sourceEnd, end) }] : [];
  });
  const merged = mergeAnalysis(after.map((s) => ({ ...s, isNew: true })), clean);

  const oldOf = (tick: number, inside: (f: Segment) => boolean) => before.findIndex((f) => inside(f) && (tick === f.start || tick === f.end));
  const mapStart = (t: number) => t + shiftAt(t);
  const mapEnd = (t: number) => {
    const i = oldOf(t, (f) => f.end === t);
    return i >= 0 && match.has(i) ? after[match.get(i)!].end : t + shiftAt(t - 1);
  };
  const ranges = <R extends StyleRange | StrumRange>(list: R[]): R[] => {
    let floor = 0;
    return list.flatMap((r) => {
      const start = Math.max(floor, mapStart(r.start));
      const end = mapEnd(r.end);
      if (end <= start) return [];
      floor = end;
      return [{ ...r, start, end, ...('anchor' in r && { anchor: mapStart(r.anchor) }) }];
    });
  };
  return {
    segments: merged, styleRanges: ranges(styleRanges), strumRanges: ranges(strumRanges), removed,
    kept: clean.filter((s) => !s.blank).length, added: merged.filter((s) => s.isNew).length,
  };
}
