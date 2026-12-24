import type { KeySigEvent, Note, Song, TempoEvent, TimeSigEvent } from './types';

/** 自作のサンプル進行。[コード名(テスト用), 拍数, ノート番号...] */
type Step = [string, number, ...number[]];
export interface Sample {
  id: string; title: string; note: string; bpm: number; steps: Step[];
  /** 1 拍ずつ弾き直す */
  restrike?: boolean;
  timeSigs?: TimeSigEvent[]; tempos?: TempoEvent[]; keySigs?: KeySigEvent[];
}

export const SAMPLES: Sample[] = [
  {
    id: 'triads', title: '三和音の進行', note: 'C → G → Am → F を 2 回。低めの高さ', bpm: 100,
    steps: [
      ['C', 4, 48, 55, 60, 64], ['G', 4, 43, 55, 59, 62], ['Am', 4, 45, 57, 60, 64], ['F', 4, 41, 57, 60, 65],
      ['C', 4, 48, 55, 60, 64], ['G', 4, 43, 55, 59, 62], ['Am', 4, 45, 57, 60, 64], ['F', 4, 41, 57, 60, 65],
    ],
  },
  {
    id: 'sevenths', title: '7th の進行', note: 'Dm7 → G7 → Cmaj7 → Am7 など。1 拍ずつ弾き直し', bpm: 88, restrike: true,
    steps: [
      ['Dm7', 4, 50, 60, 65, 69], ['G7', 4, 43, 59, 65, 67], ['Cmaj7', 4, 48, 59, 64, 67], ['Am7', 4, 45, 60, 64, 67],
      ['Fmaj7', 4, 41, 60, 64, 69], ['Bm7b5', 2, 47, 57, 62, 65], ['E7', 2, 40, 56, 62, 64], ['Am', 4, 45, 57, 60, 64],
    ],
  },
  {
    id: 'rising', title: '途中から高くなる進行', note: '前半は低め、後半は 1 オクターブ近く高い', bpm: 112,
    steps: [
      ['C', 4, 48, 55, 60, 64], ['F', 4, 53, 57, 60, 65], ['G', 4, 55, 59, 62, 67], ['C', 4, 60, 64, 67],
      ['C', 4, 60, 64, 67, 72], ['F', 4, 60, 65, 69, 72], ['G', 4, 62, 67, 71, 74], ['C', 4, 64, 67, 72, 76],
    ].map((s) => s as Step),
  },
  {
    id: 'slash', title: '分数コードの進行', note: 'ベースが C → B → A → G と下がる', bpm: 76,
    steps: [
      ['C', 4, 48, 60, 64, 67], ['G/B', 4, 47, 59, 62, 67], ['Am7', 4, 45, 60, 64, 67], ['C/G', 4, 43, 60, 64, 67],
      ['F', 4, 41, 60, 65, 69], ['D/F#', 4, 42, 57, 62, 69], ['Gsus4', 2, 43, 60, 62, 67], ['G', 2, 43, 59, 62, 67],
    ],
  },
  {
    id: 'rock', title: 'ロック系の進行', note: 'パワーコードの範囲指定を試すのに向く', bpm: 132,
    steps: [
      ['E', 4, 40, 56, 59, 64], ['G', 4, 43, 55, 59, 62], ['A', 4, 45, 57, 61, 64], ['C', 2, 48, 55, 60, 64], ['D', 2, 50, 57, 62, 66],
      ['Em', 4, 40, 55, 59, 64], ['C', 4, 48, 55, 60, 64], ['D', 4, 50, 57, 62, 66], ['E', 4, 40, 56, 59, 64],
    ],
  },
];

export function sampleSong(sample: Sample, ppq = 480): Song {
  const notes: Note[] = [];
  let tick = 0;
  for (const [, beats, ...midis] of sample.steps) {
    const hits = sample.restrike ? beats : 1;
    const len = (beats / hits) * ppq;
    for (let h = 0; h < hits; h++) {
      for (const midi of midis) {
        notes.push({ midi, start: tick + h * len, end: tick + (h + 1) * len - Math.round(ppq / 24), velocity: 84 });
      }
    }
    tick += beats * ppq;
  }
  notes.sort((a, b) => a.start - b.start || a.midi - b.midi);
  return {
    name: sample.title, ppq,
    tempos: sample.tempos ?? [{ tick: 0, usPerBeat: Math.round(60e6 / sample.bpm) }],
    timeSigs: sample.timeSigs ?? [{ tick: 0, numerator: 4, denominator: 4, metronome: 24, thirtyseconds: 8 }],
    keySigs: sample.keySigs ?? [],
    tracks: [{ id: '1:0', name: 'コード', channel: 0, isDrum: false, notes }],
    endTick: Math.max(...notes.map((n) => n.end)),
  };
}
