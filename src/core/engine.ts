import type { ChordName, GuitarStyle, Segment, StyleRange, Technique, Voicing, VoicingSettings } from './types';
import { pc } from './types';
import { bassPc } from './chord/qualities';
import { styleAt } from './style/ranges';
import { formatFrets } from './voicing/basicShapes';
import { moveCost, staticCost } from './voicing/cost';
import { generateVoicings } from './voicing/generate';
import { STYLE_PROFILES } from './voicing/guitarStyle';
import { dedupeByPitch, pickVaried, type Ranked } from './voicing/pick';
import { voicingFromFrets } from './voicing/match';
import { applyRange, isPlayable } from './voicing/range';
import { bestPath } from './voicing/recommend';
import { octaves, powerChords } from './voicing/techniques';
import { PREFERENCES } from './voicing/weights';

/** 区間の ID → 固定した押さえ方 */
export interface Pin {
  frets: string;
  technique: Technique;
  /** 元の MIDI の音の並びから読み取った形。候補の一覧になくても、そのまま使う */
  fromSource?: true;
}
export type Pins = Record<string, Pin>;

export interface PlanInput {
  segments: Pick<Segment, 'id' | 'start' | 'chosen' | 'sourceNotes'>[];
  styleRanges: StyleRange[];
  pins: Pins;
  settings: VoicingSettings;
}
export interface PlanItem {
  id: string;
  technique: Technique;
  guitar: GuitarStyle;
  /** 実際に使う形。「不明」のときは null */
  voicing: Voicing | null;
  /** 固定がないと仮定したときではなく、今の固定に合わせたおすすめ */
  recommended: string | null;
  pinned: boolean;
  /** 固定した形が、今の設定では使えなくなった */
  pinLost: boolean;
  choices: Voicing[];
  /** もう一方のギター向きの形 */
  others: Voicing[];
  /** 分数コードのベース音を使っていない */
  bassIgnored: boolean;
}

const LAYER_SIZE = 24;
const CHOICES = 6;

function rawVoicings(chord: ChordName, source: Segment['sourceNotes'], technique: Technique, guitar: GuitarStyle, s: VoicingSettings): Voicing[] {
  const config = { ...s.config, maxFret: Math.min(s.config.maxFret, STYLE_PROFILES[guitar].maxFret) };
  if (technique === 'power') return applyRange(powerChords(chord, config, s.powerNotes), s.profile, chord.root);
  if (technique === 'octave') {
    const target = s.octaveTarget === 'top' && source.length ? pc(Math.max(...source.map((n) => n.midi))) : chord.root;
    return applyRange(octaves(target, config), s.profile, target);
  }
  return applyRange(generateVoicings(chord, config), s.profile, bassPc(chord));
}

export function rankedVoicings(chord: ChordName, source: Segment['sourceNotes'], technique: Technique, guitar: GuitarStyle, s: VoicingSettings): Ranked[] {
  return dedupeByPitch(rawVoicings(chord, source, technique, guitar, s).map((voicing) => ({
    voicing, cost: staticCost(voicing, source, guitar, s.preference, s.registerOffset, s.octaveTarget),
  })));
}

/** 全区間の候補とおすすめを計算する。画面からもワーカーからも呼ぶ */
export function makePlan({ segments, styleRanges, pins, settings }: PlanInput): PlanItem[] {
  const memo = new Map<string, Ranked[]>();
  const rank = (seg: PlanInput['segments'][number], technique: Technique, guitar: GuitarStyle): Ranked[] => {
    if (!seg.chosen) return [];
    const key = JSON.stringify([seg.chosen, seg.sourceNotes.map((n) => n.midi), technique, guitar]);
    let r = memo.get(key);
    if (!r) { r = rankedVoicings(seg.chosen, seg.sourceNotes, technique, guitar, settings); memo.set(key, r); }
    return r;
  };
  const rows = segments.map((seg) => {
    const style = styleAt(styleRanges, seg.start);
    const technique = style?.technique ?? 'chord';
    const guitar = style?.guitar ?? settings.guitar;
    const ranked = rank(seg, technique, guitar);
    const pin = pins[seg.id];
    let pinned: Ranked | undefined;
    if (pin && seg.chosen && pin.technique === technique) {
      const match = (r: Ranked) => formatFrets(r.voicing.frets) === pin.frets;
      pinned = ranked.find(match) ?? rank(seg, technique, guitar === 'electric' ? 'acoustic' : 'electric').find(match);
      if (!pinned && pin.fromSource) {
        const v = voicingFromFrets(pin.frets, technique, seg.chosen, settings.config);
        if (v && v.notes.length <= settings.profile.maxNotes && v.notes.every((n) => isPlayable(n, settings.profile))) pinned = { voicing: v, cost: 0 };
      }
    }
    return { seg, technique, guitar, ranked, pin, pinned };
  });

  const layers = rows.map((r) => (r.pinned ? [r.pinned] : r.ranked.slice(0, LAYER_SIZE)));
  const weight = PREFERENCES[settings.preference].move;
  const path = bestPath(layers, (a, b) => weight * moveCost(a, b));

  return rows.map((r, i) => {
    const used = path[i] === null ? null : layers[i][path[i]!];
    // 候補には、今使っている形を必ず入れる
    const picked = pickVaried(r.ranked, CHOICES).map((x) => x.voicing);
    const choices = used && !picked.some((v) => v.frets === used.voicing.frets) ? [used.voicing, ...picked.filter((v) => v.notes.join() !== used.voicing.notes.join()).slice(0, CHOICES - 1)] : picked;
    const pitch = new Set(choices.map((v) => v.notes.join()));
    const others = r.technique === 'chord'
      ? pickVaried(rank(r.seg, 'chord', r.guitar === 'electric' ? 'acoustic' : 'electric').filter((x) => !pitch.has(x.voicing.notes.join())), CHOICES).map((x) => x.voicing)
      : [];
    const chord = r.seg.chosen;
    return {
      id: r.seg.id, technique: r.technique, guitar: r.guitar, voicing: used?.voicing ?? null,
      recommended: used && !r.pinned ? formatFrets(used.voicing.frets) : null,
      pinned: !!r.pinned, pinLost: !!r.pin && !r.pinned, choices, others,
      bassIgnored: r.technique !== 'chord' && !!chord && bassPc(chord) !== chord.root,
    };
  });
}
