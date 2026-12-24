import { pc } from './types';
import type { KeySigEvent, Note } from './types';

export type Spelling = 'sharp' | 'flat' | 'mixed';
const NAMES: Record<Spelling, string[]> = {
  sharp: ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'],
  flat: ['C', 'Db', 'D', 'Eb', 'E', 'F', 'Gb', 'G', 'Ab', 'A', 'Bb', 'B'],
  mixed: ['C', 'C#', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B'],
};

export const pcName = (n: number, s: Spelling = 'mixed') => NAMES[s][pc(n)];
/** Kontakt 式の音名(中央の C = C3 = 60) */
export const noteName = (midi: number, s: Spelling = 'mixed') => `${pcName(midi, s)}${Math.floor(midi / 12) - 2}`;

/** 調号があればそれに、なければ使われている音から推定した調に合わせる */
export function autoSpelling(keySigs: KeySigEvent[], notes: Note[]): Spelling {
  const fromFifths = (f: number): Spelling => (f > 0 ? 'sharp' : f < 0 ? 'flat' : 'mixed');
  // 多くの DAW は調を決めなくても「調号なし」を書き出すため、0 は手がかりにしない
  const sig = keySigs.find((k) => k.key !== 0);
  if (sig) return fromFifths(sig.key);
  const weight = Array(12).fill(0);
  for (const n of notes) weight[pc(n.midi)] += n.end - n.start;
  let best = 0;
  let bestScore = -1;
  for (const f of [0, 1, -1, 2, -2, 3, -3, 4, -4, 5, -5, 6]) {
    const tonic = pc(f * 7);
    const score = [0, 2, 4, 5, 7, 9, 11].reduce((s, i) => s + weight[pc(tonic + i)], 0);
    if (score > bestScore) { best = f; bestScore = score; }
  }
  return fromFifths(best);
}
