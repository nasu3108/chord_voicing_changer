import type { ChordName, GuitarConfig, Voicing } from '../types';
import { pc } from '../types';
import { fifthOf } from '../chord/qualities';
import { fingering } from './fingering';
import { notesOf } from './generate';

/** 弦の間隔をもとに形を作るので、チューニングが変わっても使える */
function build(config: GuitarConfig, rootPc: number, make: (string: number, fret: number, fretFor: (s: number, note: number) => number) => (number | null)[] | null): (number | null)[][] {
  const open = config.openNotes.map((n) => n + config.capo);
  const maxFret = config.maxFret - config.capo;
  const out: (number | null)[][] = [];
  for (let s = 0; s < open.length - 1; s++) {
    for (let f = pc(rootPc - open[s]); f <= maxFret; f += 12) {
      const frets = make(s, f, (t, note) => note - open[t]);
      if (frets && frets.every((x) => x === null || (x >= 0 && x <= maxFret)) && fingering(frets, config.fingers)) out.push(frets);
    }
  }
  return out;
}

const wrap = (frets: (number | null)[], config: GuitarConfig, technique: 'power' | 'octave'): Voicing => ({
  frets, notes: notesOf(frets, config), technique, origin: 'technique', omitted: [], dropped: [], bassChanged: false,
});

/** パワーコード: ルート + 5 度(+ 1 オクターブ上のルート)。6・5・4 弦ルート */
export function powerChords(chord: ChordName, config: GuitarConfig, size: 2 | 3): Voicing[] {
  const n = config.openNotes.length;
  const fifth = fifthOf(chord.quality);
  return build(config, chord.root, (s, f, fretFor) => {
    if (s + 2 >= n || s > n - 4) return null;
    const root = config.openNotes[s] + config.capo + f;
    const frets: (number | null)[] = Array(n).fill(null);
    frets[s] = f;
    frets[s + 1] = fretFor(s + 1, root + fifth);
    if (size === 3) frets[s + 2] = fretFor(s + 2, root + 12);
    return frets;
  }).map((x) => wrap(x, config, 'power'));
}

/** オクターブ奏法: 間の弦を 1 本ミュートして、同じ音を 1 オクターブ離して鳴らす */
export function octaves(notePc: number, config: GuitarConfig): Voicing[] {
  const n = config.openNotes.length;
  return build(config, notePc, (s, f, fretFor) => {
    if (s + 2 >= n) return null;
    const frets: (number | null)[] = Array(n).fill(null);
    frets[s] = f;
    frets[s + 2] = fretFor(s + 2, config.openNotes[s] + config.capo + f + 12);
    return frets;
  }).map((x) => wrap(x, config, 'octave'));
}
