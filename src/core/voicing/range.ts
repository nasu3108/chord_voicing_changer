import type { OutputProfile, Voicing } from '../types';
import { pc } from '../types';

/** 出力するときに足す半音数 */
export const outputShift = (p: OutputProfile): number => p.octaveShift + (p.lowNotePolicy === 'octaveUp' ? 12 : 0);

/** ギターとしての高さの音を、そのまま出力してよいか */
export function isPlayable(note: number, p: OutputProfile): boolean {
  const out = note + outputShift(p);
  return out >= Math.max(0, p.low) && out <= Math.min(127, p.high) && !(out >= p.forbidden[0] && out <= p.forbidden[1]);
}

/** 範囲外の音を省いた形にする。残りが少なすぎれば null */
function dropOutside(v: Voicing, p: OutputProfile, bass: number): Voicing | null {
  const notes = v.notes.filter((n) => isPlayable(n, p));
  if (notes.length < Math.min(3, v.notes.length)) return null;
  const have = new Set(notes.map(pc));
  const lost = [...new Set(v.notes.map(pc))].filter((x) => !have.has(x));
  return {
    ...v, notes, dropped: v.notes.filter((n) => !isPlayable(n, p)),
    omitted: [...new Set([...v.omitted, ...lost])], bassChanged: pc(notes[0]) !== bass,
  };
}

/**
 * 演奏範囲の外に出る音の扱いは、この関数だけで決める。
 * - keepRoot / octaveUp: 範囲に収まる形だけを使う。1 つもなければ、音を省いた形で補う
 * - dropLow: 元の形のまま、範囲外の音だけを省く
 */
export function applyRange(voicings: Voicing[], p: OutputProfile, bass: number): Voicing[] {
  const sized = voicings.filter((v) => v.notes.length <= p.maxNotes);
  const inside = sized.filter((v) => v.notes.every((n) => isPlayable(n, p)));
  if (p.lowNotePolicy !== 'dropLow' && inside.length) return inside;
  return sized.flatMap((v) => dropOutside(v, p, bass) ?? []);
}
