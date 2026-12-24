import type { ChordName, GuitarConfig, Note, Technique, Voicing, VoicingSettings } from '../types';
import { pc } from '../types';
import { basicShapesFor, formatFrets, parseFrets } from './basicShapes';
import { staticCost } from './cost';
import { fingering } from './fingering';
import { OPEN_MIX_MAX_FRET, innerMutes, toVoicing } from './generate';
import { isPlayable } from './range';
import { octaves, powerChords } from './techniques';

type Frets = (number | null)[];
export interface Match { chord: ChordName; voicing: Voicing }

/** パワーコードかオクターブ奏法の音の並びなら、その奏法とコード名を返す */
export function techniqueOf(notes: number[]): { technique: Technique; chord: ChordName } | null {
  const gaps = notes.slice(1).map((n) => n - notes[0]);
  const root = notes.length ? pc(notes[0]) : 0;
  if (gaps.length === 1 && gaps[0] === 12) return { technique: 'octave', chord: { root, quality: '5' } };
  const quality = ({ 6: 'dim', 7: '5', 8: 'aug' } as Record<number, string>)[gaps[0]];
  if (quality && (gaps.length === 1 || (gaps.length === 2 && gaps[1] === 12))) return { technique: 'power', chord: { root, quality } };
  return null;
}

/** ちょうどこの高さの音を鳴らす押さえ方を、弦への割り当てを総当たりして集める */
function shapesFor(notes: number[], config: GuitarConfig): Frets[] {
  const open = config.openNotes.map((n) => n + config.capo);
  const out: Frets[] = [];
  const frets: Frets = [];
  const step = (rest: number[]) => {
    const s = frets.length;
    if (rest.length > open.length - s) return;
    if (s === open.length) {
      const top = Math.max(...frets.map((f) => f ?? 0));
      if (frets.includes(0) && top > OPEN_MIX_MAX_FRET) return;
      if (innerMutes(frets) <= 2 && fingering(frets, config.fingers)) out.push([...frets]);
      return;
    }
    frets.push(null);
    step(rest);
    frets.pop();
    rest.forEach((n, i) => {
      const f = n - open[s];
      if (f < 0 || f > config.maxFret - config.capo || rest.indexOf(n) !== i) return;
      frets.push(f);
      step(rest.filter((_, k) => k !== i));
      frets.pop();
    });
  };
  step(notes);
  return out;
}

/** 押さえ方の表記から、画面や計算に使う情報を作る。その奏法で作れない形なら null */
export function voicingFromFrets(text: string, technique: Technique, chord: ChordName, config: GuitarConfig): Voicing | null {
  if (technique !== 'chord') {
    const all = technique === 'power' ? [...powerChords(chord, config, 3), ...powerChords(chord, config, 2)]
      : config.openNotes.flatMap((_, s) => {
        const f = parseFrets(text)[s];
        return typeof f === 'number' ? octaves(pc(config.openNotes[s] + config.capo + f), config) : [];
      });
    return all.find((v) => formatFrets(v.frets) === text) ?? null;
  }
  const basic = chord.bass === undefined && config.capo === 0
    ? basicShapesFor(chord.root, chord.quality, config.maxFret).find((b) => formatFrets(b.frets) === text) : undefined;
  const frets = parseFrets(text);
  return toVoicing(frets, chord, config, basic ? 'basic' : 'computed', basic?.family ?? (frets.includes(0) ? 'open' : 'movable'));
}

/**
 * 元の音の並びが、そのままギターで押さえられるなら、その形を返す。
 * 同じ高さの音を鳴らす形が 2 つ以上あれば、押さえやすいものを選ぶ(鳴る音は同じ)
 */
export function matchVoicing(source: Note[], chosen: ChordName | null, s: VoicingSettings): Match | null {
  const all = source.map((n) => n.midi).sort((a, b) => a - b);
  for (const notes of [all, [...new Set(all)]]) {
    if (notes.length < 2 || notes.length > Math.min(s.profile.maxNotes, s.config.openNotes.length)) continue;
    if (!notes.every((n) => isPlayable(n, s.profile))) continue;
    const special = techniqueOf(notes);
    const chord = special?.chord ?? chosen;
    if (!chord) return null;
    const list = special
      ? special.technique === 'octave' ? octaves(chord.root, s.config) : powerChords(chord, s.config, notes.length === 2 ? 2 : 3)
      : shapesFor(notes, s.config).map((f) => voicingFromFrets(formatFrets(f), 'chord', chord, s.config)!);
    const ranked = list.filter((v) => v.notes.join() === notes.join())
      .map((voicing) => ({ voicing, cost: staticCost(voicing, source, s.guitar, s.preference, s.registerOffset, s.octaveTarget) }))
      .sort((a, b) => a.cost - b.cost);
    if (ranked.length) return { chord, voicing: ranked[0].voicing };
  }
  return null;
}
