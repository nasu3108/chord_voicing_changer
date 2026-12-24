import { describe, expect, it } from 'vitest';
import { toOutputNotes } from '../src/core/convert';
import { makePlan } from '../src/core/engine';
import { readMidi } from '../src/core/midi/read';
import { writeSong } from '../src/core/midi/write';
import { outputTrackName } from '../src/core/reimport';
import { SAMPLES, sampleSong } from '../src/core/samples';
import type { Song } from '../src/core/types';
import { formatFrets } from '../src/core/voicing/basicShapes';
import { matchVoicing } from '../src/core/voicing/match';
import { outputShift } from '../src/core/voicing/range';
import { INITIAL, reducer, sourceMatches, type Action, type Project } from '../src/ui/state';
import { TECHNIQUES, settingsFor } from './helpers';

const load = (song: Song, ...actions: Action[]): Project => actions.reduce(reducer, reducer(INITIAL, { type: 'load', song })).project!;
const planOf = (p: Project) => makePlan({ segments: p.segments, styleRanges: p.styleRanges, pins: p.pins, settings: p.voicing });
const fretsOf = (p: Project) => planOf(p).map((x) => x.voicing && formatFrets(x.voicing.frets));
const pitches = (p: Project) => planOf(p).map((x) => x.voicing?.notes.join(' '));
function exported(p: Project, name = outputTrackName(outputShift(p.voicing.profile))): Song {
  const notes = toOutputNotes(p.song, p.segments, planOf(p).map((x) => x.voicing), p.voicing.profile, p.output);
  return readMidi(writeSong(p.song, notes, name));
}

describe('保存した MIDI を読み込み直す', () => {
  it('ギターの種類・奏法・高さ・書き出しの設定によらず、押さえ方も、もう一度保存した中身も変わらない', () => {
    for (const guitar of ['electric', 'acoustic'] as const) for (const technique of TECHNIQUES) for (const octaveShift of [0, 12] as const) {
      for (const [i, sample] of SAMPLES.entries()) {
        const { voicing } = load(sampleSong(sample));
        const base = load(sampleSong(sample),
          { type: 'voicing', patch: { ...settingsFor(guitar, i % 2 ? 'dropLow' : 'keepRoot'), profile: { ...voicing.profile, octaveShift, lowNotePolicy: i % 2 ? 'dropLow' : 'keepRoot' } } },
          { type: 'output', patch: { lead: i * 10, gap: [10, 30, 60, 120, 240][i], keepRests: i === 1 } },
          // 前半だけ奏法を変え、ふつうのコードとの境目も作る
          { type: 'select', from: 0, to: 3 }, { type: 'style', patch: { technique } });
        const first = exported(base);
        const again = load(first);
        const label = `${guitar} ${technique} ${octaveShift} ${sample.id}`;
        expect(pitches(again), label).toEqual(planOf(base).map((x) => x.voicing!.notes.join(' ')));
        expect(planOf(again).every((x) => x.pinned), label).toBe(true);
        expect(planOf(again).map((x) => x.technique), label).toEqual(planOf(base).map((x) => x.technique));
        expect(exported(again).tracks[0].notes, label).toEqual(first.tracks[0].notes);
      }
    }
  });
  it('選び直した形も残り、同じコードで形だけ違う並びをまとめない', () => {
    const song = sampleSong(SAMPLES[0]);
    const base = load(song);
    const [a, b] = base.segments;
    const edited = load(song);
    const p: Project = {
      ...edited, segments: [a, { ...b, chosen: a.chosen, sourceNotes: a.sourceNotes }],
      pins: { [a.id]: { frets: 'x32010', technique: 'chord' }, [b.id]: { frets: 'x35553', technique: 'chord' } },
    };
    expect(fretsOf(load(exported(p)))).toEqual(['x32010', 'x35553']);
  });
  it('固定をすべて外すと、おすすめに戻せる', () => {
    const p = load(exported(load(sampleSong(SAMPLES[0]))), { type: 'unpinAll' });
    expect(planOf(p).some((x) => x.pinned)).toBe(false);
  });
});

describe('ほかの MIDI', () => {
  const chord = { root: 0, quality: 'maj' };
  const at = (midis: number[]) => midis.map((midi) => ({ midi, start: 0, end: 480, velocity: 80 }));
  const s = settingsFor('electric', 'keepRoot');
  it('自動では固定せず、選んだときだけ元の形にする', () => {
    const song = exported(load(sampleSong(SAMPLES[2])), 'Piano');
    const p = load(song);
    expect(p.pins).toEqual({});
    expect(sourceMatches(p).length).toBe(p.segments.length);
    const kept = load(song, { type: 'pinSource' });
    expect(pitches(kept)).toEqual(p.segments.map((x) => x.sourceNotes.map((n) => n.midi).join(' ')));
  });
  it('別のコードに変えた区間は、元の音に戻さない', () => {
    const song = exported(load(sampleSong(SAMPLES[2])));
    const p = load(song);
    const changed = load(song, { type: 'restore', project: p }, { type: 'rename', id: p.segments[0].id, chord: { root: 0, quality: 'maj7' } }, { type: 'pinSource' });
    expect(changed.pins[p.segments[0].id]).toBeUndefined();
    expect(planOf(changed)[0].voicing!.notes.some((n) => n % 12 === 11)).toBe(true);
    // 変えた結果を保存して読み直しても、変えたあとの形が残る
    expect(pitches(load(exported(changed)))).toEqual(pitches(changed));
  });
  it('押さえられない並びや、範囲外の音を含む並びは当てはめない', () => {
    expect(formatFrets(matchVoicing(at([48, 52, 55, 60, 64]), chord, s)!.voicing.frets)).toBe('x32010');
    expect(matchVoicing(at([60, 61, 62, 63]), chord, s)).toBeNull();
    expect(matchVoicing(at([43, 48, 52]), chord, s)).toBeNull();
  });
});
