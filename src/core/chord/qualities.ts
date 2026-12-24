import type { ChordName } from '../types';
import { pc } from '../types';
import { pcName, type Spelling } from '../noteName';

export interface Quality {
  id: string;
  /** コード名でルートの後ろに付ける文字 */
  symbol: string;
  /** ルートからの半音数(0〜11) */
  tones: number[];
  /** 省いてよい音。先に書いたものから省く */
  optional: number[];
  /** 名前の候補を並べるときの、珍しさ(大きいほど後ろ) */
  rarity: number;
  aliases?: string[];
}

const q = (id: string, symbol: string, tones: number[], optional: number[], rarity: number, aliases?: string[]): Quality =>
  ({ id, symbol, tones, optional, rarity, aliases });

export const QUALITIES: Quality[] = [
  q('maj', '', [0, 4, 7], [7], 0, ['M', 'maj', 'major']),
  q('m', 'm', [0, 3, 7], [7], 0, ['min', '-']),
  q('7', '7', [0, 4, 7, 10], [7], 0.1, ['dom7']),
  q('m7', 'm7', [0, 3, 7, 10], [7], 0.1, ['min7', '-7']),
  q('maj7', 'maj7', [0, 4, 7, 11], [7], 0.1, ['M7', 'ma7', '△7', '△']),
  q('mMaj7', 'mMaj7', [0, 3, 7, 11], [7], 0.6, ['mM7', 'm(maj7)', 'minMaj7']),
  q('6', '6', [0, 4, 7, 9], [7], 0.4, ['M6']),
  q('m6', 'm6', [0, 3, 7, 9], [7], 0.5, ['min6']),
  q('sus4', 'sus4', [0, 5, 7], [], 0.3, ['sus']),
  q('sus2', 'sus2', [0, 2, 7], [], 0.4),
  q('7sus4', '7sus4', [0, 5, 7, 10], [7], 0.4, ['7sus']),
  q('dim', 'dim', [0, 3, 6], [], 0.3, ['o', '°', 'm(b5)', 'mb5']),
  q('m7b5', 'm7b5', [0, 3, 6, 10], [], 0.3, ['m7(b5)', 'ø', 'ø7', 'm7-5']),
  q('dim7', 'dim7', [0, 3, 6, 9], [], 0.4, ['o7', '°7']),
  q('aug', 'aug', [0, 4, 8], [], 0.4, ['+', '#5']),
  q('7#5', '7#5', [0, 4, 8, 10], [], 0.7, ['aug7', '+7', '7(#5)', '7+5']),
  q('add9', 'add9', [0, 2, 4, 7], [7], 0.3, ['(add9)', 'add2']),
  q('madd9', 'm(add9)', [0, 2, 3, 7], [7], 0.4, ['madd9', 'madd2']),
  q('9', '9', [0, 2, 4, 7, 10], [7, 0], 0.3),
  q('maj9', 'maj9', [0, 2, 4, 7, 11], [7, 0], 0.3, ['M9', 'maj7(9)', 'M7(9)']),
  q('m9', 'm9', [0, 2, 3, 7, 10], [7, 0], 0.3, ['min9', 'm7(9)']),
  q('69', '6(9)', [0, 2, 4, 7, 9], [7, 0], 0.6, ['69', '6/9', '6add9']),
  q('7b9', '7b9', [0, 1, 4, 7, 10], [7, 0], 0.5, ['7(b9)']),
  q('7#9', '7#9', [0, 3, 4, 7, 10], [7, 0], 0.5, ['7(#9)']),
  q('9sus4', '9sus4', [0, 2, 5, 7, 10], [7, 0], 0.6, ['7sus4(9)', '9sus']),
  q('m11', 'm11', [0, 2, 3, 5, 7, 10], [7, 2, 0], 0.8, ['m7(11)', 'min11']),
  q('13', '13', [0, 2, 4, 7, 9, 10], [7, 2, 0], 0.6, ['7(13)']),
  q('5', '5', [0, 7], [], 0.2, ['no3', '(no3)']),
];

const BY_ID = new Map(QUALITIES.map((x) => [x.id, x]));
export function getQuality(id: string): Quality {
  const found = BY_ID.get(id);
  if (!found) throw new Error(`未登録のコードの種類: ${id}`);
  return found;
}

export const bassPc = (c: ChordName) => c.bass ?? c.root;
/** コード名に含まれる音の種類(分数コードのベース音も含む) */
export function chordPcs(c: ChordName): number[] {
  const s = new Set(getQuality(c.quality).tones.map((t) => pc(c.root + t)));
  s.add(bassPc(c));
  return [...s];
}
/** パワーコードなどに使う 5 度。dim は減 5 度、aug は増 5 度 */
export function fifthOf(quality: string): 6 | 7 | 8 {
  const { tones } = getQuality(quality);
  if (tones.includes(7)) return 7;
  return tones.includes(6) ? 6 : tones.includes(8) ? 8 : 7;
}

export const sameChord = (a: ChordName | null, b: ChordName | null) =>
  a === b || (!!a && !!b && a.root === b.root && a.quality === b.quality && bassPc(a) === bassPc(b));

export function formatChord(c: ChordName | null, s: Spelling = 'mixed'): string {
  if (!c) return '不明';
  const slash = c.bass !== undefined && c.bass !== c.root ? `/${pcName(c.bass, s)}` : '';
  return `${pcName(c.root, s)}${getQuality(c.quality).symbol}${slash}`;
}

const LETTERS: Record<string, number> = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
const parsePc = (s: string) => pc(LETTERS[s[0]] + (s[1] === '#' ? 1 : s[1] === 'b' ? -1 : 0));

/** 「F#m7b5」「G/B」などの文字からコード名を作る。読み取れなければ null */
export function parseChord(text: string): ChordName | null {
  const t = text.trim().replace(/♯/g, '#').replace(/♭/g, 'b').replace(/\s+/g, '');
  const m = /^([A-Ga-g][#b]?)(.*?)(?:\/([A-Ga-g][#b]?))?$/.exec(t);
  if (!m) return null;
  const root = parsePc(m[1][0].toUpperCase() + (m[1][1] ?? ''));
  const quality = QUALITIES.find((x) => x.symbol === m[2] || x.aliases?.includes(m[2]));
  if (!quality) return null;
  const bass = m[3] ? parsePc(m[3][0].toUpperCase() + (m[3][1] ?? '')) : root;
  return bass === root ? { root, quality: quality.id } : { root, quality: quality.id, bass };
}
