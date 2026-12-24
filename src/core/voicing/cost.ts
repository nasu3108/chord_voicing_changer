import type { GuitarStyle, Note, Preference, Voicing } from '../types';
import { fingering, type Fingering } from './fingering';
import { innerMutes } from './generate';
import { STYLE_PROFILES } from './guitarStyle';
import { PREFERENCES, WEIGHTS } from './weights';

const fingerCache = new WeakMap<Voicing['frets'], Fingering>();
const EMPTY: Fingering = { fingers: 9, barre: null, min: 0, max: 0, extraBarres: 0 };
export function fingeringOf(v: Voicing): Fingering {
  let f = fingerCache.get(v.frets);
  if (!f) { f = fingering(v.frets) ?? EMPTY; fingerCache.set(v.frets, f); }
  return f;
}

/** 1 つの形の難しさ。小さいほど押さえやすい */
export function fingeringCost(v: Voicing, style: GuitarStyle): number {
  const w = WEIGHTS.fingering;
  const s = STYLE_PROFILES[style];
  const f = fingeringOf(v);
  let c = (f.max - f.min) * w.perFretOfSpan + f.fingers * w.perFinger;
  if (f.max - f.min >= 4) c += w.wideStretch;
  c += f.extraBarres * w.extraBarre;
  if (f.barre) c += s.barre + (f.barre.to - f.barre.from + 1) * s.barrePerString;
  c += f.min * w.perPosition + Math.max(0, f.min - s.comfortableFret) * s.highFret;
  c += v.dropped.length * w.droppedNote + (v.bassChanged ? w.bassChanged : 0);
  if (v.technique !== 'chord') return c;
  const mutes = innerMutes(v.frets);
  if (mutes) {
    const bass = v.frets.findIndex((x) => x !== null);
    const bassSide = v.frets[bass + 1] === null ? 1 : 0;
    c += bassSide * w.bassSideMute + (mutes - bassSide) * w.innerMute;
  }
  if (v.frets.includes(0)) c -= s.openBonus;
  c += v.omitted.length ? w.omittedFifth + (v.omitted.length - 1) * w.omittedOther : 0;
  if (v.origin === 'computed') c += s.computed;
  if (v.family) c += s.offFamily[v.family];
  const n = v.notes.length;
  c += (Math.max(0, s.strings.min - n) + Math.max(0, n - s.strings.max)) * s.strings.penalty;
  return c;
}

/** 元の和音との高さのずれ(半音)。正なら元より高い */
export function registerGap(v: Voicing, source: Note[], offset: number, octaveTarget: 'root' | 'top'): number {
  if (!source.length) return 0;
  const midis = source.map((n) => n.midi);
  const top = Math.max(...midis) + offset;
  if (v.technique === 'chord' || (v.technique === 'octave' && octaveTarget === 'top')) return v.notes.at(-1)! - top;
  // パワーコードとルートのオクターブは音が少ないので、最低音どうしで比べる
  return v.notes[0] - (Math.min(...midis) + offset);
}

export function registerCost(gap: number): number {
  const w = WEIGHTS.register;
  const over = Math.max(0, Math.abs(gap) - w.freeSemitones);
  return over * w.perSemitone + over * over * w.squared;
}

/** 前の形から次の形へ移る難しさ */
export function moveCost(a: Voicing, b: Voicing): number {
  const w = WEIGHTS.move;
  const fa = fingeringOf(a);
  const fb = fingeringOf(b);
  // すべて開放弦の形には、手の位置がない
  const distance = fa.min && fb.min ? Math.abs(fa.min - fb.min) : 0;
  let changed = 0;
  let common = 0;
  let diff: number | null = null;
  let same = true;
  for (let i = 0; i < a.frets.length; i++) {
    const x = a.frets[i];
    const y = b.frets[i];
    if (x !== y && y !== null && y > 0) changed++;
    if (x === y && x) common++;
    if ((x === null) !== (y === null) || x === 0 || y === 0) same = false;
    else if (x !== null && y !== null) { if (diff === null) diff = y - x; else if (diff !== y - x) same = false; }
  }
  const c = distance * w.perFretOfPosition + changed * w.perChangedString;
  return Math.max(0, (same ? c * w.sameShapeFactor : c) - common * w.commonFinger);
}

/** 移動以外の点数の合計 */
export function staticCost(v: Voicing, source: Note[], style: GuitarStyle, pref: Preference, offset: number, octaveTarget: 'root' | 'top'): number {
  const p = PREFERENCES[pref];
  return p.fingering * fingeringCost(v, style)
    + p.register * registerCost(registerGap(v, source, offset, octaveTarget))
    + p.lowPosition * fingeringOf(v).min;
}
