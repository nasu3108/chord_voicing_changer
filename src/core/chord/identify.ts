import type { ChordName } from '../types';
import { pc } from '../types';
import { QUALITIES } from './qualities';

/** 点数の重み。初期値は仮のもの */
const W = {
  hit: 1,
  rootIsBass: 1.5,
  missingFifth: 0.4,
  missingTension: 0.5,
  missingThird: 1.2,
  /** ベース音がコードの構成音でない分数コード(C/D など) */
  foreignBass: 1.6,
};
/** これより低い点数しか付かなければ「不明」とする */
const MIN_SCORE = 1.5;
const MAX_CANDIDATES = 6;

export interface Scored { chord: ChordName; score: number }

export function scoreChords(notes: number[]): Scored[] {
  if (!notes.length) return [];
  const pcs = new Set(notes.map(pc));
  const bass = pc(Math.min(...notes));
  if (pcs.size < 2) return [];
  const out: Scored[] = [];
  for (const root of pcs) {
    for (const quality of QUALITIES) {
      const tones = new Set(quality.tones.map((t) => pc(root + t)));
      const extra = [...pcs].filter((p) => !tones.has(p));
      const foreign = extra.length === 1 && extra[0] === bass && pcs.size >= 4;
      if (extra.length && !foreign) continue;
      let score = [...pcs].filter((p) => tones.has(p)).length * W.hit - quality.rarity;
      let ok = true;
      let missing = 0;
      for (const t of quality.tones) {
        if (pcs.has(pc(root + t))) continue;
        missing++;
        const isThird = t === 4 || t === 3;
        // 3 度を省いてよいのは、7 度などほかの手がかりが残る場合だけ
        if (t === 7 && quality.optional.includes(7)) score -= W.missingFifth;
        else if (t !== 0 && quality.optional.includes(t)) score -= W.missingTension;
        else if (isThird && ['7', 'maj7'].includes(quality.id)) score -= W.missingThird;
        else ok = false;
      }
      if (!ok || missing > 2 || (missing === 2 && pcs.size < 3)) continue;
      if (root === bass) score += W.rootIsBass;
      if (foreign) score -= W.foreignBass;
      out.push({ chord: root === bass ? { root, quality: quality.id } : { root, quality: quality.id, bass }, score });
    }
  }
  return out.sort((a, b) => b.score - a.score || a.chord.root - b.chord.root);
}

export function identify(notes: number[]): { candidates: ChordName[]; chosen: ChordName | null } {
  const scored = scoreChords(notes);
  const candidates = scored.slice(0, MAX_CANDIDATES).map((s) => s.chord);
  return { candidates, chosen: scored.length && scored[0].score >= MIN_SCORE ? candidates[0] : null };
}
