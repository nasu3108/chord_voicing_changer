import type { Note } from './types';

/** Session Guitarist の実機で確かめるための MIDI。36〜47 の音は入れない */
const PPQ = 480;
const BAR = PPQ * 4;
export const CHECK_SONG = {
  ppq: PPQ, tempos: [{ tick: 0, usPerBeat: 600000 }], keySigs: [],
  timeSigs: [{ tick: 0, numerator: 4, denominator: 4, metronome: 24, thirtyseconds: 8 }],
};

const hold = (bar: number, midis: number[], bars = 1, gap = 20): Note[] =>
  midis.map((midi) => ({ midi, start: bar * BAR, end: (bar + bars) * BAR - gap, velocity: 90 }));

const C = [48, 52, 55, 60, 64];
const F = [53, 60, 65, 69];
const chain = (gap: number) => [C, F, C, F].flatMap((c, i) => hold(i * 2, c, 2, gap));

export const CHECK_FILES: { file: string; title: string; notes: Note[] }[] = [
  { file: '01_middle-c.mid', title: '中央の C(60)だけ', notes: hold(0, [60], 4) },
  { file: '02_low-end.mid', title: '48〜52 の単音', notes: [48, 49, 50, 51, 52].flatMap((n, i) => hold(i * 2, [n], 2)) },
  { file: '03_high-end.mid', title: '86〜94 の単音', notes: [86, 88, 90, 92, 94].flatMap((n, i) => hold(i * 2, [n], 2)) },
  { file: '04_six-notes.mid', title: '3 音 → 4 音 → 5 音 → 6 音の C', notes: [3, 4, 5, 6].flatMap((k, i) => hold(i * 2, [48, 55, 60, 64, 67, 72].slice(0, k), 2)) },
  { file: '05_gap-small.mid', title: 'コードの切り替わり(すき間 10 tick)', notes: chain(10) },
  { file: '06_gap-medium.mid', title: 'コードの切り替わり(すき間 16 分音符)', notes: chain(120) },
  { file: '07_gap-large.mid', title: 'コードの切り替わり(すき間 4 分音符)', notes: chain(480) },
  { file: '08_power-chords.mid', title: 'パワーコード C5 → D5 → F5 → G5', notes: [48, 50, 53, 55].flatMap((r, i) => hold(i * 2, [r, r + 7, r + 12], 2)) },
  { file: '09_octaves.mid', title: 'オクターブ奏法 C → D → F → G', notes: [48, 50, 53, 55].flatMap((r, i) => hold(i * 2, [r, r + 12], 2)) },
];
