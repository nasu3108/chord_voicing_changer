import type { Voicing } from '../types';
import { fingeringOf } from './cost';

export interface Ranked { voicing: Voicing; cost: number }

/** 位置の違いを表す分類 */
export function placeOf(v: Voicing): string {
  if (v.frets.includes(0)) return 'ローポジション';
  return `${v.frets.length - v.frets.findIndex((f) => f !== null)} 弦ルート`;
}
/** 画面に出す見出し。最低音がルートでないこともあるので「○ 弦から」と書く */
export function placeLabel(v: Voicing): string {
  if (v.frets.includes(0)) return '開放弦を使う形';
  return `${v.frets.length - v.frets.findIndex((f) => f !== null)} 弦から・${fingeringOf(v).min} フレット`;
}

/** 鳴る音の高さの組が同じものは、点数の良い 1 つだけ残す */
export function dedupeByPitch(list: Ranked[]): Ranked[] {
  const best = new Map<string, Ranked>();
  for (const r of list) {
    const key = r.voicing.notes.join();
    const old = best.get(key);
    if (!old || r.cost < old.cost) best.set(key, r);
  }
  return [...best.values()].sort((a, b) => a.cost - b.cost);
}

/** 点数順に、置き場所の違うものを混ぜて選ぶ。list は点数順であること */
export function pickVaried(list: Ranked[], count: number): Ranked[] {
  const picked: Ranked[] = [];
  const places = new Set<string>();
  for (const r of list) {
    const place = placeOf(r.voicing);
    if (picked.length < count && !places.has(place)) { places.add(place); picked.push(r); }
  }
  for (const r of list) {
    if (picked.length >= count) break;
    if (picked.includes(r)) continue;
    // 1 音違うだけの似た形ばかり並べない
    const near = picked.some((q) => q.voicing.frets.filter((f, i) => f !== r.voicing.frets[i]).length <= 1);
    if (!near) picked.push(r);
  }
  return picked.sort((a, b) => a.cost - b.cost);
}
