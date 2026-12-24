import type { Preference } from '../types';

/** 点数の重み。小さいほど良い。初期値は仮のもの(ギターの種類による違いは guitarStyle.ts) */
export const WEIGHTS = {
  fingering: {
    perFretOfSpan: 0.35,
    perFinger: 0.35,
    /** 鳴らさない弦が途中に挟まる(1 本ごと) */
    innerMute: 1.5,
    /** 最低音のすぐ上の弦だけを鳴らさない形(3x345x など)。押さえた指で触れて消せる */
    bassSideMute: 0.5,
    /** 5 フレットにまたがる形 */
    wideStretch: 2,
    /** 人差し指以外の指でも、2 本以上の弦をまとめて押さえる(1 か所ごと) */
    extraBarre: 0.6,
    omittedFifth: 0.3,
    omittedOther: 0.9,
    /** 同じくらいの形なら、低い位置を選ぶ(1 フレットごと) */
    perPosition: 0.005,
    droppedNote: 0.5,
    /** 省いたために最低音がベース音でなくなった */
    bassChanged: 1,
  },
  move: {
    perFretOfPosition: 0.35,
    /** 押さえる場所が変わる弦(1 本ごと) */
    perChangedString: 0.12,
    /** 同じ形のまま動かせるときの割引 */
    sameShapeFactor: 0.6,
    /** 押さえたままにできる指(1 本ごと) */
    commonFinger: 0.15,
  },
  register: {
    perSemitone: 0.25,
    /** ずれの 2 乗に掛ける。小さなずれは許し、大きなずれは強く避ける */
    squared: 0.07,
    /** この半音数までのずれは気にしない */
    freeSemitones: 1,
  },
};

/** 選び方の好み。各項目に掛ける倍率 */
export const PREFERENCES: Record<Preference, { label: string; fingering: number; move: number; register: number; lowPosition: number }> = {
  balanced: { label: 'バランス', fingering: 1, move: 1, register: 1, lowPosition: 0 },
  easy: { label: '押さえやすさ優先', fingering: 1.8, move: 1.3, register: 0.5, lowPosition: 0 },
  register: { label: '元の高さに合わせる', fingering: 0.7, move: 0.6, register: 2, lowPosition: 0 },
  low: { label: '低いポジション中心', fingering: 1, move: 1, register: 0.3, lowPosition: 0.4 },
};
