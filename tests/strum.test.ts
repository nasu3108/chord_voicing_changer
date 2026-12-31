import { describe, expect, it } from 'vitest';
import { makePlan } from '../src/core/engine';
import { readMidi } from '../src/core/midi/read';
import { writeSong } from '../src/core/midi/write';
import { SAMPLES, sampleSong } from '../src/core/samples';
import {
  DEFAULT_STRUM_OUTPUT, PATTERN_STEPS, STRUM_PRESETS, applyStrum, parseStrum, resizeStrum, stringNotes, toStrumNotes, type StrumOutput, type StrumStep,
} from '../src/core/strum';
import { ticksToSeconds } from '../src/core/timeline';
import { INITIAL, reducer, type Action, type Project } from '../src/ui/state';

const load = (i = 0): Project => reducer(INITIAL, { type: 'load', song: sampleSong(SAMPLES[i]) }).project!;
const pad = (t: string, unit: 8 | 16 = 8): StrumStep[] => {
  const steps = parseStrum(t, unit);
  return [...steps, ...parseStrum('-'.repeat(PATTERN_STEPS - steps.length), unit)];
};
function render(p: Project, steps: StrumStep[] | null, output: Partial<StrumOutput> = {}, span = [p.segments[0].start, p.segments.at(-1)!.end]) {
  const plan = makePlan({ segments: p.segments, styleRanges: p.styleRanges, pins: p.pins, settings: p.voicing });
  return toStrumNotes({
    song: p.song, segments: p.segments, voicings: plan.map((x) => x.voicing), config: p.voicing.config, profile: p.voicing.profile,
    patterns: steps ? [{ id: 'a', name: '', steps }] : [], ranges: steps ? applyStrum([], span[0], span[1], 'a') : [],
    output: { ...DEFAULT_STRUM_OUTPUT, ...output },
  });
}

describe('ストラムの MIDI', () => {
  it('ひな形は 2 小節ちょうど', () => { for (const x of STRUM_PRESETS) expect(x.steps.length, x.name).toBe(PATTERN_STEPS); });
  it('ダウンは低い弦から、アップは高い弦から、1 本ずつずれて鳴る', () => {
    const p = load();
    const { notes } = render(p, pad('SdSu'), { unset: 'silent' });
    const down = notes.filter((n) => n.start < 110);
    const up = notes.filter((n) => n.start >= 110 && n.start < 240);
    const strings = stringNotes(makePlan({ segments: p.segments, styleRanges: [], pins: {}, settings: p.voicing })[0].voicing!, p.voicing.config, p.voicing.profile);
    expect(down.map((n) => n.midi)).toEqual(strings);
    expect(up.map((n) => n.midi)).toEqual([...strings].reverse());
    for (const g of [down, up]) for (let i = 1; i < g.length; i++) expect(g[i].start).toBeGreaterThan(g[i - 1].start);
    // 隣の弦との差は、設定した 10 ミリ秒
    expect(ticksToSeconds(p.song, down[1].start) * 1000).toBeCloseTo(10, 0);
    expect(Math.max(...down.map((n) => n.end))).toBeLessThan(up[0].start);
  });
  it('アクセントは強く、ミュートは短くしてキーを切り替える', () => {
    const { notes, keys } = render(load(), pad('S=M=S>='), { unset: 'silent' });
    const at = (t: number) => notes.filter((n) => n.start >= t && n.start < t + 120);
    expect(at(480)[0].velocity - at(0)[0].velocity).toBe(22);
    expect(at(240).every((n) => n.muted && n.end - n.start < 120)).toBe(true);
    expect(keys.slice(0, 3).map((k) => k.midi)).toEqual([36, 37, 36]);
    expect(keys[1].start).toBeLessThan(240);
    expect(keys[1].start).toBeGreaterThan(at(0).at(-1)!.start);
    expect(keys[0].end).toBeLessThan(keys[1].start);
    expect(render(load(), pad('S=M='), { openKey: null, muteKey: null }).keys).toEqual([]);
  });
  it('コードの変わり目の直前に弾いて伸ばす音は、次のコードで弾く', () => {
    const p = load();
    const steps = pad(`${'-'.repeat(14)}S===`);
    const next = p.segments[1];
    const pitches = (anticipate: boolean) => new Set(render(p, steps, { anticipate, unset: 'silent' }, [0, p.segments[1].end]).notes.map((n) => n.midi % 12));
    const root = next.chosen!.root;
    expect(pitches(true).has(root)).toBe(true);
    expect(pitches(true)).not.toEqual(pitches(false));
  });
  it('アップを高い弦だけにすると、弾かない弦は鳴り続ける', () => {
    const p = { ...load(), pins: {} };
    const { notes } = render(p, pad('S=S=S=', 8).map((s, i) => ({ ...s, dir: i === 2 ? 'up' as const : 'down' as const })), { upStrings: 2, unset: 'silent' });
    const low = notes.find((n) => n.start === 0)!;
    expect(low.end).toBeGreaterThan(240 + 100);
    expect(low.end).toBeLessThan(480);
  });
  it('ストラムを決めていないコードは、1 回鳴らして伸ばすか、鳴らさない', () => {
    const p = load();
    const { notes } = render(p, null);
    expect(new Set(notes.map((n) => Math.floor(n.start / 1920))).size).toBe(p.segments.length);
    expect(render(p, null, { unset: 'silent' }).notes).toEqual([]);
  });
  it('どの進行とひな形でも、範囲・重なり・書き出しが正しい', () => {
    for (let i = 0; i < SAMPLES.length; i++) for (const preset of STRUM_PRESETS) for (const spreadMs of [4, 20, 40]) for (const upStrings of [2, 6]) {
      const p = load(i);
      const { notes, keys } = render(p, preset.steps, { spreadMs, upStrings });
      const label = `${SAMPLES[i].id} ${preset.name} ${spreadMs}`;
      expect(notes.length, label).toBeGreaterThan(0);
      expect(notes.every((n) => n.midi >= 48 && n.midi <= 94 && n.end > n.start && n.velocity <= 127), label).toBe(true);
      expect(keys.every((k) => k.midi === 36 || k.midi === 37), label).toBe(true);
      const byPitch = Map.groupBy([...notes, ...keys], (n) => n.midi);
      for (const list of byPitch.values()) {
        list.sort((a, b) => a.start - b.start);
        for (let k = 1; k < list.length; k++) expect(list[k].start, label).toBeGreaterThanOrEqual(list[k - 1].end);
      }
      const starts = notes.map((n) => n.start);
      expect(new Set(starts).size, label).toBe(starts.length);
      expect(readMidi(writeSong(p.song, [...keys, ...notes], 'x')).tracks[0].notes.length).toBe(notes.length + keys.length);
    }
  });
});

describe('ストラムの範囲', () => {
  it('あとから決めた方で上書きし、残った部分のパターンの頭は変えない', () => {
    const r = applyStrum(applyStrum([], 0, 100, 'a'), 40, 60, 'b');
    expect(r).toEqual([
      { start: 0, end: 40, patternId: 'a', anchor: 0 }, { start: 40, end: 60, patternId: 'b', anchor: 40 }, { start: 60, end: 100, patternId: 'a', anchor: 0 },
    ]);
    expect(resizeStrum(r, 1, 20, 60).map((x) => [x.start, x.end, x.patternId])).toEqual([[0, 20, 'a'], [20, 60, 'b'], [60, 100, 'a']]);
  });
  it('選んだコードに割り当てて、消すと範囲も消える', () => {
    const actions: Action[] = [
      { type: 'load', song: sampleSong(SAMPLES[0]) }, { type: 'select', from: 1, to: 2 },
      { type: 'addStrum', pattern: { id: 'a', name: 'A', steps: STRUM_PRESETS[0].steps } },
    ];
    const s = actions.reduce(reducer, INITIAL);
    expect(s.project!.strumRanges).toEqual([{ start: 1920, end: 5760, patternId: 'a', anchor: 1920 }]);
    expect(reducer(s, { type: 'deleteStrum', id: 'a' }).project!.strumRanges).toEqual([]);
  });
});
