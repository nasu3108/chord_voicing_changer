import type { GuitarStyle } from '../types';

/** エレキとアコギの違いは、すべてここに置く。数値は仮のもので、聴いてもらって調整する */
export interface StyleProfile {
  label: string;
  maxFret: number;
  /** 基本の形のうち、その楽器らしくない側に足す点数 */
  offFamily: { open: number; movable: number };
  /** 鳴らす弦の数の、好ましい範囲と、外れたときの 1 本あたりの点数 */
  strings: { min: number; max: number; penalty: number };
  /** セーハの点数(固定分と、押さえる弦 1 本ごと) */
  barre: number;
  barrePerString: number;
  /** このフレットより上は、1 フレットごとに点数を足す */
  comfortableFret: number;
  highFret: number;
  /** 開放弦を使う形を軽くする点数 */
  openBonus: number;
  /** 計算で作った形に足す点数 */
  computed: number;
}

export const STYLE_PROFILES: Record<GuitarStyle, StyleProfile> = {
  acoustic: {
    label: 'アコギ', maxFret: 12,
    offFamily: { open: 0, movable: 0.2 },
    strings: { min: 5, max: 6, penalty: 0.8 },
    barre: 0.8, barrePerString: 0.08, comfortableFret: 5, highFret: 0.15, openBonus: 1, computed: 2,
  },
  electric: {
    label: 'エレキ', maxFret: 15,
    offFamily: { open: 0.8, movable: 0 },
    strings: { min: 3, max: 4, penalty: 0.2 },
    barre: 0.2, barrePerString: 0.04, comfortableFret: 9, highFret: 0.15, openBonus: 0, computed: 1.5,
  },
};
