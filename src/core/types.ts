/** 時刻はすべて tick(MIDI の最小の時間単位)、音の高さは MIDI ノート番号で扱う。 */

export interface Note {
  midi: number;
  start: number;
  end: number;
  /** 1〜127 */
  velocity: number;
}

export interface Track {
  id: string;
  name: string;
  /** 0 始まり。9 がドラム(チャンネル 10) */
  channel: number;
  isDrum: boolean;
  notes: Note[];
}

export interface TempoEvent { tick: number; usPerBeat: number }
export interface TimeSigEvent {
  tick: number; numerator: number; denominator: number; metronome: number; thirtyseconds: number;
}
export interface KeySigEvent { tick: number; key: number; scale: number }

export interface Song {
  name: string;
  ppq: number;
  tempos: TempoEvent[];
  timeSigs: TimeSigEvent[];
  keySigs: KeySigEvent[];
  tracks: Track[];
  /** 最後のノートが終わる位置 */
  endTick: number;
}

export interface ChordName {
  /** ルートの音の種類(0 = C 〜 11 = B) */
  root: number;
  quality: string;
  /** ルート以外が最低音のときだけ入れる */
  bass?: number;
}

export interface Segment {
  id: string;
  start: number;
  end: number;
  /** 元の和音が実際に鳴り終わる位置(休みを残す設定で使う) */
  sourceEnd: number;
  sourceNotes: Note[];
  candidates: ChordName[];
  /** null は「不明」 */
  chosen: ChordName | null;
  /** ユーザーが手で直した区間。解析し直しても残す */
  edited: boolean;
  /** あとから差し込んだ空白。コードを選ぶと、ふつうの区間と同じように鳴る */
  blank?: boolean;
  /** 追加で読み込んだ MIDI で、新しく入ったか変わった区間 */
  isNew?: boolean;
}
/** コードの決まっていない空白か */
export const isBlank = (s: Pick<Segment, 'blank' | 'chosen'>): boolean => !!s.blank && !s.chosen;

export type GuitarStyle = 'acoustic' | 'electric';
export type Technique = 'chord' | 'power' | 'octave';

export interface StyleRange {
  start: number;
  end: number;
  technique: Technique;
  /** 省略時は曲全体の設定を使う */
  guitar?: GuitarStyle;
}

export interface GuitarConfig {
  /** 6 弦から 1 弦の順の開放弦 */
  openNotes: number[];
  maxFret: number;
  capo: number;
  fingers: number;
}

export type LowNotePolicy = 'keepRoot' | 'dropLow' | 'octaveUp';

export interface OutputProfile {
  low: number;
  high: number;
  /** この範囲は、設定にかかわらず絶対に出力しない(キースイッチ) */
  forbidden: [number, number];
  octaveShift: -12 | 0 | 12;
  maxNotes: number;
  lowNotePolicy: LowNotePolicy;
}

export interface Voicing {
  /** 6 弦から 1 弦の順。null は鳴らさない弦 */
  frets: (number | null)[];
  /** 実際に鳴らす音(ギターとしての高さ。低い順、出力時の移調は含まない) */
  notes: number[];
  technique: Technique;
  origin: 'basic' | 'computed' | 'technique';
  /** 基本の形のうち、開放弦の形か動かして使う形か */
  family?: 'open' | 'movable';
  /** コードの構成音のうち、含まれていない音の種類 */
  omitted: number[];
  /** 演奏範囲の都合で省いた音 */
  dropped: number[];
  /** 鳴る最低音が、コード名のベース音と違う */
  bassChanged: boolean;
}

export type Preference = 'balanced' | 'easy' | 'register' | 'low';

export interface VoicingSettings {
  guitar: GuitarStyle;
  config: GuitarConfig;
  profile: OutputProfile;
  preference: Preference;
  /** 元の和音の最高音を何半音ずらして考えるか。正の値で早く高い位置へ移る */
  registerOffset: number;
  powerNotes: 2 | 3;
  octaveTarget: 'root' | 'top';
}

export const DEFAULT_CONFIG: GuitarConfig = {
  openNotes: [40, 45, 50, 55, 59, 64], maxFret: 15, capo: 0, fingers: 4,
};

/** Electric Vintage / Electric Mint。範囲はマニュアルの鍵盤の図(C2〜A#5)による */
export const DEFAULT_PROFILE: OutputProfile = {
  low: 48, high: 94, forbidden: [36, 47], octaveShift: 0, maxNotes: 6, lowNotePolicy: 'keepRoot',
};

export const DEFAULT_VOICING_SETTINGS: VoicingSettings = {
  guitar: 'electric', config: DEFAULT_CONFIG, profile: DEFAULT_PROFILE, preference: 'balanced',
  registerOffset: 0, powerNotes: 3, octaveTarget: 'root',
};

export const pc = (n: number): number => ((n % 12) + 12) % 12;
