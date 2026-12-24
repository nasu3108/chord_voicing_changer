import type { ChordName, GuitarConfig, Voicing } from '../types';
import { pc } from '../types';
import { bassPc, chordPcs, getQuality } from '../chord/qualities';
import { STANDARD_TUNING, basicShapesFor, formatFrets } from './basicShapes';
import { fingering } from './fingering';

type Frets = (number | null)[];

export function notesOf(frets: Frets, config: GuitarConfig): number[] {
  return frets.flatMap((f, s) => (f === null ? [] : [config.openNotes[s] + config.capo + f])).sort((a, b) => a - b);
}
export function innerMutes(frets: Frets): number {
  const first = frets.findIndex((f) => f !== null);
  const last = frets.findLastIndex((f) => f !== null);
  return frets.slice(first, last + 1).filter((f) => f === null).length;
}

export function toVoicing(frets: Frets, chord: ChordName, config: GuitarConfig, origin: Voicing['origin'], family?: Voicing['family']): Voicing {
  const notes = notesOf(frets, config);
  const have = new Set(notes.map(pc));
  return {
    frets, notes, technique: 'chord', origin, family, dropped: [], bassChanged: false,
    omitted: chordPcs(chord).filter((p) => !have.has(p)),
  };
}

/** 開放弦と一緒に押さえてよい、最も高いフレット */
export const OPEN_MIX_MAX_FRET = 4;

interface Rules { omit: Set<number>; maxInnerMutes: number; minStrings: number }

/** 指板を弦ごとにたどって、条件に合う押さえ方をすべて集める */
function search(chord: ChordName, config: GuitarConfig, rules: Rules): Frets[] {
  const tones = new Set(chordPcs(chord));
  const required = [...tones].filter((p) => !rules.omit.has(p));
  const bass = bassPc(chord);
  const open = config.openNotes.map((n) => n + config.capo);
  const strings = open.length;
  const maxFret = config.maxFret - config.capo;
  const found = new Map<string, Frets>();
  for (let pos = 1; pos <= maxFret; pos++) {
    const reach = Math.min(maxFret, pos + (pos >= 7 ? 4 : 3));
    const frets: Frets = [];
    const step = (s: number, floor: number, sounding: number, mutes: number, pending: number) => {
      if (s === strings) {
        if (sounding < rules.minStrings) return;
        // 同じ形を何度も数えないよう、いちばん低いフレットが pos のものだけ残す
        let lowest = 99;
        for (const f of frets) if (f && f < lowest) lowest = f;
        if (lowest !== pos && !(pos === 1 && lowest === 99)) return;
        for (const p of required) if (!frets.some((f, i) => f !== null && pc(open[i] + f) === p)) return;
        if (fingering(frets, config.fingers)) found.set(formatFrets(frets), [...frets]);
        return;
      }
      frets.push(null);
      if (!sounding) step(s + 1, floor, 0, 0, 0);
      else step(s + 1, floor, sounding, mutes, pending + 1);
      frets.pop();
      if (mutes + pending > rules.maxInnerMutes) return;
      const tryFret = (f: number) => {
        const note = open[s] + f;
        if (!tones.has(pc(note)) || (!sounding && pc(note) !== bass) || note < floor) return;
        frets.push(f);
        step(s + 1, sounding ? floor : note, sounding + 1, mutes + pending, 0);
        frets.pop();
      };
      // 高い位置で開放弦を混ぜる形は、つながりが悪いので作らない
      if (pos <= 3 && !frets.some((f) => f !== null && f > OPEN_MIX_MAX_FRET)) tryFret(0);
      const top = frets.includes(0) ? Math.min(reach, OPEN_MIX_MAX_FRET) : reach;
      for (let f = pos; f <= top; f++) tryFret(f);
    };
    step(0, -Infinity, 0, 0, 0);
  }
  return [...found.values()];
}

const cache = new Map<string, Voicing[]>();

/** コード 1 つの押さえ方をすべて作る(演奏範囲や元の高さは考えない) */
export function generateVoicings(chord: ChordName, config: GuitarConfig): Voicing[] {
  const key = JSON.stringify([chord.root, chord.quality, bassPc(chord), config]);
  const hit = cache.get(key);
  if (hit) return hit;

  const out: Voicing[] = [];
  const seen = new Set<string>();
  const add = (v: Voicing) => {
    const t = formatFrets(v.frets);
    if (!seen.has(t)) { seen.add(t); out.push(v); }
  };
  const standard = config.capo === 0 && config.openNotes.join() === STANDARD_TUNING.join();
  if (standard && bassPc(chord) === chord.root) {
    for (const s of basicShapesFor(chord.root, chord.quality, config.maxFret)) add(toVoicing(s.frets, chord, config, 'basic', s.family));
  }

  // 省いてよい音を順に増やしながら探す。5 度 → テンションの一部やルート(ベースが別のとき)
  const quality = getQuality(chord.quality);
  const optional = quality.optional.map((t) => pc(chord.root + t))
    .filter((p) => p !== bassPc(chord));
  // 分数コードでは、和音が 3 音しか残らないことのないよう、三和音の音は残す
  const levels: Set<number>[] = [new Set()];
  for (const p of optional) levels.push(new Set([...levels.at(-1)!, p]));
  // 三和音は省かない。4 音なら 1 つ、5 音なら 2 つまで省いた形も最初から候補に入れる。
  // 省く音を増やした探索は、省かない形もすべて含む
  const usable = levels[Math.min(levels.length - 1, Math.max(0, quality.tones.length - 3))];
  let computed = search(chord, config, { omit: usable, maxInnerMutes: 1, minStrings: 3 });
  if (computed.length < 6 && usable !== levels.at(-1)) {
    computed = search(chord, config, { omit: levels.at(-1)!, maxInnerMutes: 1, minStrings: 3 });
  }
  // 2 音しかないコード名(C5 など)や、3 音で作れないとき
  if (!computed.length) {
    computed = search(chord, config, { omit: levels.at(-1)!, maxInnerMutes: 2, minStrings: 2 });
  }
  for (const f of computed) add(toVoicing(f, chord, config, 'computed', f.includes(0) ? 'open' : 'movable'));
  if (cache.size > 1000) cache.clear();
  cache.set(key, out);
  return out;
}
