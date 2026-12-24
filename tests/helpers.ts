import { QUALITIES, chordPcs, fifthOf, formatChord } from '../src/core/chord/qualities';
import { DEFAULT_OUTPUT, toOutputNotes, type OutputSettings } from '../src/core/convert';
import { makePlan, type PlanItem } from '../src/core/engine';
import { readMidi } from '../src/core/midi/read';
import { writeSong } from '../src/core/midi/write';
import { SAMPLES, sampleSong } from '../src/core/samples';
import type { ChordName, LowNotePolicy, Note, Segment, Song, StyleRange, Technique, VoicingSettings } from '../src/core/types';
import { DEFAULT_CONFIG, DEFAULT_PROFILE, DEFAULT_VOICING_SETTINGS, pc } from '../src/core/types';
import { outputShift } from '../src/core/voicing/range';

/** 押さえ方の情報を使わず、音の高さだけから「標準のギターで弾けるか」を総当たりで調べる */
export function playable(notes: number[]): boolean {
  const open = DEFAULT_CONFIG.openNotes;
  const go = (i: number, from: number, frets: number[]): boolean => {
    if (i === notes.length) {
      const f = frets.filter((x) => x > 0);
      return !f.length || Math.max(...f) - Math.min(...f) <= 4;
    }
    for (let s = from; s < open.length; s++) {
      const f = notes[i] - open[s];
      if (f >= 0 && f <= DEFAULT_CONFIG.maxFret && go(i + 1, s + 1, [...frets, f])) return true;
    }
    return false;
  };
  return go(0, 0, []);
}

export function convert(song: Song, segments: Segment[], settings: VoicingSettings, ranges: StyleRange[] = [], output: Partial<OutputSettings> = {}) {
  const plan = makePlan({ segments, styleRanges: ranges, pins: {}, settings });
  const notes = toOutputNotes(song, segments, plan.map((p) => p.voicing), settings.profile, { ...DEFAULT_OUTPUT, ...output });
  return { plan, back: readMidi(writeSong(song, notes, 'ギター')).tracks[0].notes };
}

export function check(segments: Segment[], plan: PlanItem[], back: Note[], settings: VoicingSettings) {
  const groups = [...Map.groupBy(back, (n) => n.start).entries()].sort((a, b) => a[0] - b[0]).map(([, g]) => g);
  const sounding = segments.map((s, i) => ({ s, p: plan[i] })).filter((x) => x.p.voicing);
  if (groups.length !== sounding.length) throw new Error('コード 1 つにつき 1 回になっていない');
  groups.forEach((g, i) => {
    const { s, p } = sounding[i];
    const chord = s.chosen!;
    const label = `${formatChord(chord)} ${p.technique} ${settings.profile.lowNotePolicy} ${settings.guitar}: ${g.map((n) => n.midi)}`;
    const allowed = p.technique === 'chord' ? chordPcs(chord)
      : p.technique === 'power' ? [chord.root, pc(chord.root + fifthOf(chord.quality))]
        : settings.octaveTarget === 'root' ? [chord.root] : s.sourceNotes.map((n) => pc(n.midi));
    for (const n of g) {
      if (!allowed.includes(pc(n.midi))) throw new Error(`構成音でない: ${label}`);
      if (n.midi < 48 || n.midi > 94) throw new Error(`演奏範囲の外: ${label}`);
      if (n.velocity > 110) throw new Error(`強すぎる: ${label}`);
      if (n.end !== g[0].end) throw new Error(`長さが違う: ${label}`);
      if (groups[i + 1] && n.end >= groups[i + 1][0].start) throw new Error(`次と重なる: ${label}`);
    }
    if (!playable(g.map((n) => n.midi - outputShift(settings.profile)).sort((a, b) => a - b))) throw new Error(`押さえられない: ${label}`);
  });
}

export const POLICIES: LowNotePolicy[] = ['keepRoot', 'dropLow', 'octaveUp'];
export const TECHNIQUES: Technique[] = ['chord', 'power', 'octave'];
export const settingsFor = (guitar: 'electric' | 'acoustic', lowNotePolicy: LowNotePolicy): VoicingSettings =>
  ({ ...DEFAULT_VOICING_SETTINGS, guitar, profile: { ...DEFAULT_PROFILE, lowNotePolicy } });


/** 12 ルート × 全種類 × 分数のベース × 高さ × 低音の扱いを、書き出して読み戻す */
export function checkEverything(guitar: 'electric' | 'acoustic') {
    const song = sampleSong(SAMPLES[0]);
    for (const policy of POLICIES) for (const top of [58, 67, 79]) {
      const chords: ChordName[] = QUALITIES.flatMap((q, k) => Array.from({ length: 12 }, (_, root) => (
        root % 3 === 0 ? { root, quality: q.id, bass: pc(root + q.tones[1 + (k % (q.tones.length - 1))]) } : { root, quality: q.id })));
      const segments: Segment[] = chords.map((chosen, i) => ({
        id: String(i), start: i * 480, end: (i + 1) * 480, sourceEnd: (i + 1) * 480, candidates: [], chosen, edited: false,
        sourceNotes: [{ midi: top, start: i * 480, end: (i + 1) * 480, velocity: 127 }],
      }));
      const settings = settingsFor(guitar, policy);
      const { plan, back } = convert(song, segments, settings);
      const none = plan.filter((p) => !p.voicing).map((p) => formatChord(chords[Number(p.id)]));
      if (none.length) throw new Error(`押さえ方がない: ${none}`);
      check(segments, plan, back, settings);
    }
}
