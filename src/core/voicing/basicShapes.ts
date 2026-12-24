import { pc } from '../types';

export interface BasicShape {
  quality: string;
  root: number;
  frets: (number | null)[];
  family: 'open' | 'movable';
}

/** `x32010` や `x-10-12-12-12-10` を、6 弦から 1 弦の順のフレット番号にする */
export function parseFrets(text: string): (number | null)[] {
  return (text.includes('-') ? text.split('-') : [...text]).map((c) => (c === 'x' ? null : Number(c)));
}
export function formatFrets(frets: (number | null)[]): string {
  const sep = frets.some((f) => f !== null && f >= 10) ? '-' : '';
  return frets.map((f) => (f === null ? 'x' : f)).join(sep);
}

/** ローポジション 25 個。[種類, ルート, 形] */
const OPEN: [string, number, string][] = [
  ['maj', 0, 'x32010'], ['maj', 2, 'xx0232'], ['maj', 4, '022100'], ['maj', 7, '320003'], ['maj', 9, 'x02220'],
  ['m', 2, 'xx0231'], ['m', 4, '022000'], ['m', 9, 'x02210'],
  ['7', 0, 'x32310'], ['7', 2, 'xx0212'], ['7', 4, '020100'], ['7', 7, '320001'], ['7', 9, 'x02020'],
  ['m7', 2, 'xx0211'], ['m7', 4, '020000'], ['m7', 9, 'x02010'],
  ['maj7', 0, 'x32000'], ['maj7', 2, 'xx0222'], ['maj7', 5, 'xx3210'], ['maj7', 7, '320002'], ['maj7', 9, 'x02120'],
  ['add9', 0, 'x32030'], ['sus4', 2, 'xx0233'], ['sus4', 4, '022200'], ['sus4', 9, 'x02230'],
];

/** 動かして使う形 28 個。3 フレットで押さえた例(6 弦ルート G、5 弦ルート C、4 弦ルート F) */
const MOVABLE: [string, string[]][] = [
  ['maj', ['355433', 'x35553', 'xx3565']],
  ['m', ['355333', 'x35543', 'xx3564']],
  ['7', ['353433', 'x35353', 'xx3545']],
  ['m7', ['353333', 'x35343', 'xx3544']],
  ['maj7', ['3x443x', 'x35453', 'xx3555']],
  ['sus4', ['355533', 'x35563']],
  ['7sus4', ['353533']],
  ['m7b5', ['3x332x', 'x3434x', 'xx3444']],
  ['dim7', ['3x232x', 'x3424x', 'xx3434']],
  ['aug', ['x36554']],
  ['add9', ['x3253x']],
  ['9', ['x32333']],
  ['m9', ['x3133x']],
];
export const STANDARD_TUNING = [40, 45, 50, 55, 59, 64];

export const OPEN_SHAPES: BasicShape[] = OPEN.map(([quality, root, f]) => ({ quality, root, frets: parseFrets(f), family: 'open' }));
export const MOVABLE_SHAPES: BasicShape[] = MOVABLE.flatMap(([quality, list]) => list.map((f) => {
  const frets = parseFrets(f);
  const s = frets.findIndex((x) => x !== null);
  return { quality, root: pc(STANDARD_TUNING[s] + frets[s]!), frets, family: 'movable' as const };
}));

/** 指定のコードに使える基本の形を、すべてのポジションで返す */
export function basicShapesFor(root: number, quality: string, maxFret: number): BasicShape[] {
  const out = OPEN_SHAPES.filter((s) => s.quality === quality && s.root === root);
  const seen = new Set(out.map((s) => formatFrets(s.frets)));
  for (const s of MOVABLE_SHAPES) {
    if (s.quality !== quality) continue;
    for (let shift = pc(root - s.root) - 12; shift <= maxFret; shift += 12) {
      const frets = s.frets.map((f) => (f === null ? null : f + shift));
      const nums = frets.filter((f): f is number => f !== null);
      const text = formatFrets(frets);
      if (Math.min(...nums) < 0 || Math.max(...nums) > maxFret || seen.has(text)) continue;
      seen.add(text);
      out.push({ quality, root, frets, family: Math.min(...nums) === 0 ? 'open' : 'movable' });
    }
  }
  return out;
}
