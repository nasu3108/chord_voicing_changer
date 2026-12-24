import type { Voicing } from '../types';

/**
 * 曲全体で合計の点数が最も小さくなる並びを、動的計画法で求める。
 * 候補のないコード(不明)は null を返し、その前後の移動は数えない。
 */
export function bestPath(
  layers: { voicing: Voicing; cost: number }[][], move: (a: Voicing, b: Voicing) => number,
): (number | null)[] {
  const result: (number | null)[] = layers.map(() => null);
  let start = 0;
  while (start < layers.length) {
    if (!layers[start].length) { start++; continue; }
    let end = start;
    while (end + 1 < layers.length && layers[end + 1].length) end++;
    let total = layers[start].map((c) => c.cost);
    const back: number[][] = [];
    for (let i = start + 1; i <= end; i++) {
      const from: number[] = [];
      total = layers[i].map((c, j) => {
        let best = Infinity;
        layers[i - 1].forEach((p, k) => {
          const t = total[k] + move(p.voicing, c.voicing);
          if (t < best) { best = t; from[j] = k; }
        });
        return best + c.cost;
      });
      back.push(from);
    }
    let j = total.indexOf(Math.min(...total));
    for (let i = end; i > start; i--) { result[i] = j; j = back[i - start - 1][j]; }
    result[start] = j;
    start = end + 1;
  }
  return result;
}
