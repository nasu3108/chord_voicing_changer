import type { StyleRange } from '../types';

type Patch = Partial<Pick<StyleRange, 'technique' | 'guitar'>>;

const isPlain = (r: StyleRange) => r.technique === 'chord' && r.guitar === undefined;

function tidy(ranges: StyleRange[]): StyleRange[] {
  const out: StyleRange[] = [];
  for (const r of ranges.filter((x) => x.end > x.start && !isPlain(x)).sort((a, b) => a.start - b.start)) {
    const prev = out.at(-1);
    if (prev && prev.end === r.start && prev.technique === r.technique && prev.guitar === r.guitar) prev.end = r.end;
    else out.push({ ...r });
  }
  return out;
}

/** [start, end) に設定を重ねる。patch に書いた項目だけを上書きし、範囲どうしは重ならない */
export function applyStyle(ranges: StyleRange[], start: number, end: number, patch: Patch): StyleRange[] {
  if (end <= start) return ranges;
  const cuts = [...new Set([start, end, ...ranges.flatMap((r) => [r.start, r.end])])].sort((a, b) => a - b);
  const pieces: StyleRange[] = [];
  for (let i = 0; i + 1 < cuts.length; i++) {
    const [a, b] = [cuts[i], cuts[i + 1]];
    const base = ranges.find((r) => r.start <= a && r.end >= b);
    const inside = a >= start && b <= end;
    if (!base && !inside) continue;
    pieces.push({ technique: 'chord', ...base, ...(inside ? patch : {}), start: a, end: b });
  }
  return tidy(pieces);
}

export const clearStyle = (ranges: StyleRange[], start: number, end: number) =>
  applyStyle(ranges, start, end, { technique: 'chord', guitar: undefined });

/** 範囲の端を動かす。動かした先にある別の範囲は上書きする */
export function resizeStyle(ranges: StyleRange[], index: number, start: number, end: number): StyleRange[] {
  const r = ranges[index];
  if (!r || end <= start) return ranges;
  return applyStyle(clearStyle(ranges, r.start, r.end), start, end, { technique: r.technique, guitar: r.guitar });
}

export function styleAt(ranges: StyleRange[], tick: number): StyleRange | undefined {
  return ranges.find((r) => r.start <= tick && tick < r.end);
}
