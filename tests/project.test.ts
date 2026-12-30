import { describe, expect, it } from 'vitest';
import { parseChord, formatChord } from '../src/core/chord/qualities';
import { toOutputNotes } from '../src/core/convert';
import { makePlan } from '../src/core/engine';
import { SAMPLES, sampleSong } from '../src/core/samples';
import { STRUM_PRESETS } from '../src/core/strum';
import { listBars } from '../src/core/timeline';
import type { Song } from '../src/core/types';
import { formatFrets } from '../src/core/voicing/basicShapes';
import { WorkFileError, encode, encodeWork, openWork } from '../src/storage/project';
import { INITIAL, reducer, type Action, type Project, type State } from '../src/ui/state';

const BAR = 1920;
const CHORDS: Record<string, number[]> = {
  C: [48, 60, 64, 67], Am: [45, 60, 64, 69], F: [41, 60, 65, 69], G: [43, 59, 62, 67], Dm: [50, 62, 65, 69], Em: [52, 59, 64, 67],
};
/** 1 小節に 1 つずつコードを並べた曲。「-」は休み */
function song(text: string, ppq = 480): Song {
  const bar = ppq * 4;
  const list = text.split(' ');
  const notes = list.flatMap((c, i) => (c === '-' ? [] : CHORDS[c].map((midi) => ({ midi, start: i * bar, end: (i + 1) * bar, velocity: 80 }))));
  return {
    name: 'test', ppq, tempos: [{ tick: 0, usPerBeat: 500000 }], keySigs: [], endTick: list.length * bar,
    timeSigs: [{ tick: 0, numerator: 4, denominator: 4, metronome: 24, thirtyseconds: 8 }],
    tracks: [{ id: 't0', name: 'Keys', channel: 0, isDrum: false, notes }],
  } as unknown as Song;
}
const run = (s: State, ...actions: Action[]) => actions.reduce(reducer, s);
const load = (text: string) => run(INITIAL, { type: 'load', song: song(text) });
const names = (p: Project) => p.segments.map((s) => (s.blank && !s.chosen ? '-' : formatChord(s.chosen)));
const planOf = (p: Project) => makePlan({ segments: p.segments, styleRanges: p.styleRanges, pins: p.pins, settings: p.voicing });
const fretsOf = (p: Project) => planOf(p).map((x) => (x.voicing ? formatFrets(x.voicing.frets) : null));
const tidy = (p: Project) => {
  p.segments.forEach((s, i) => { if (i) expect(s.start).toBeGreaterThanOrEqual(p.segments[i - 1].end); expect(s.end).toBeGreaterThan(s.start); });
  expect(new Set(p.segments.map((s) => s.id)).size).toBe(p.segments.length);
};
/** 固定・奏法・ストラムを付けた曲 */
function prepared(text = 'C Am F G'): State {
  const s = load(text);
  const [a, b] = s.project!.segments;
  return run(s,
    { type: 'pin', id: a.id, pin: { frets: 'x35553', technique: 'chord' } },
    { type: 'rename', id: b.id, chord: parseChord('Am7') },
    { type: 'select', from: 2 }, { type: 'style', patch: { technique: 'power' } },
    { type: 'select', from: 2, to: 3 }, { type: 'addStrum', pattern: { id: 'p', name: 'A', steps: STRUM_PRESETS[0].steps } });
}

describe('空白の挿入', () => {
  it('後ろのコード・元の音・範囲を、入れた長さだけ後ろへずらす', () => {
    const s = prepared();
    const t = run(s, { type: 'insertBlank', at: 2 * BAR, length: BAR + 3 * (BAR / 8) });
    const p = t.project!;
    const d = BAR + 720;
    expect(names(p)).toEqual(['C', 'Am7', '-', 'F', 'G']);
    expect(p.segments.map((x) => x.start)).toEqual([0, BAR, 2 * BAR, 2 * BAR + d, 3 * BAR + d]);
    expect(p.styleRanges[0]).toMatchObject({ start: 2 * BAR + d, end: 3 * BAR + d });
    expect(p.strumRanges[0]).toMatchObject({ start: 2 * BAR + d, end: 4 * BAR + d, anchor: 2 * BAR + d });
    expect(Math.min(...p.song.tracks[0].notes.filter((n) => n.start >= 2 * BAR).map((n) => n.start))).toBe(2 * BAR + d);
    expect(t.selection).toEqual({ from: 2, to: 2 });
    tidy(p);
    // 現行の MIDI では、空白のところは鳴らさない
    const notes = toOutputNotes(p.song, p.segments, planOf(p).map((x) => x.voicing), p.voicing.profile, p.output);
    expect(notes.some((n) => n.start < 2 * BAR + d && n.end > 2 * BAR)).toBe(false);
    expect(run(t, { type: 'undo' }).project).toEqual(s.project);
    const back = run(t, { type: 'removeBlank', id: p.segments[2].id }).project!;
    expect([back.segments, back.styleRanges, back.strumRanges, back.song]).toEqual([s.project!.segments, s.project!.styleRanges, s.project!.strumRanges, s.project!.song]);
  });
  it('範囲の途中に入れると、範囲が空白をまたいで続く', () => {
    const p = run(prepared(), { type: 'insertBlank', at: 3 * BAR, length: BAR }).project!;
    expect(p.strumRanges[0]).toMatchObject({ start: 2 * BAR, end: 5 * BAR });
  });
  it('曲の頭にも入れられ、解析し直しても残り、コードも入れられる', () => {
    let s = run(prepared(), { type: 'insertBlank', at: 0, length: BAR });
    expect(s.project!.song.tempos[0].tick).toBe(0);
    s = run(s, { type: 'analysis', patch: { registerJump: 3 } });
    expect(names(s.project!)).toEqual(['-', 'C', 'Am7', 'F', 'G']);
    s = run(s, { type: 'rename', id: s.project!.segments[0].id, chord: parseChord('Dm') });
    expect(fretsOf(s.project!)[0]).not.toBeNull();
    tidy(s.project!);
  });
  it('途中の拍子の変化も一緒にずれる', () => {
    const base = song('C Am F');
    const three = { ...base, timeSigs: [...base.timeSigs, { ...base.timeSigs[0], tick: 2 * BAR, numerator: 3 }] };
    const p = run(INITIAL, { type: 'load', song: three }, { type: 'insertBlank', at: BAR, length: BAR }).project!;
    expect(listBars(p.song, 3 * BAR + 1).map((b) => [b.start, b.numerator])).toEqual([[0, 4], [BAR, 4], [2 * BAR, 4], [3 * BAR, 3]]);
  });
});

describe('MIDI の追加読み込み(曲全体)', () => {
  const merge = (s: State, text: string, ppq?: number) => run(s, { type: 'merge-midi', song: song(text, ppq), mode: 'whole' });
  const ids = (s: State) => s.project!.segments.map((x) => x.id);
  it('同じ MIDI なら、何も変わらない', () => {
    const s = prepared();
    const p = merge(s, 'C Am F G').project!;
    expect([p.segments, p.pins, p.styleRanges, p.strumRanges].map((x) => JSON.parse(JSON.stringify(x)))).toEqual([s.project!.segments, s.project!.pins, s.project!.styleRanges, s.project!.strumRanges]);
  });
  it('途中に B メロが増えても、前後のコードの設定が残る', () => {
    const s = prepared();
    const t = merge(s, 'C Am Dm Em F G');
    const p = t.project!;
    expect(names(p)).toEqual(['C', 'Am7', 'Dm', 'Em', 'F', 'G']);
    expect([ids(t)[0], ids(t)[1], ids(t)[4], ids(t)[5]]).toEqual(ids(s));
    expect(p.pins[ids(s)[0]].frets).toBe('x35553');
    expect(p.styleRanges).toEqual([{ start: 4 * BAR, end: 5 * BAR, technique: 'power' }]);
    expect(p.strumRanges).toEqual([{ start: 4 * BAR, end: 6 * BAR, patternId: 'p', anchor: 4 * BAR }]);
    expect(p.segments.map((x) => !!x.isNew)).toEqual([false, false, true, true, false, false]);
    expect(t.notice).toContain('変わっていない 4 個');
    tidy(p);
    expect(run(t, { type: 'undo' }).project).toEqual(s.project);
  });
  it('変わったコードだけ新しくし、消えたコードの固定は外す', () => {
    const s = prepared();
    const t = merge(s, 'Dm Am F');
    expect(names(t.project!)).toEqual(['Dm', 'Am7', 'F']);
    expect(t.project!.pins).toEqual({});
    expect(ids(t).slice(1)).toEqual(ids(s).slice(1, 3));
    tidy(t.project!);
  });
  it('分解能が違う MIDI でも同じとみなす', () => {
    const s = prepared();
    expect(ids(merge(s, 'C Am F G', 960))).toEqual(ids(s));
  });
  it('先に空白を入れておき、そこに音が入った MIDI を読み込める', () => {
    const s = run(prepared(), { type: 'insertBlank', at: 2 * BAR, length: 2 * BAR });
    const filled = merge(s, 'C Am Dm Em F G').project!;
    expect(names(filled)).toEqual(['C', 'Am7', 'Dm', 'Em', 'F', 'G']);
    expect(filled.segments.some((x) => x.blank)).toBe(false);
    expect(filled.strumRanges[0]).toMatchObject({ start: 4 * BAR, end: 6 * BAR });
    // まだ空いたままなら、空白を残す
    expect(names(merge(s, 'C Am - - F G').project!)).toEqual(['C', 'Am7', '-', 'F', 'G']);
  });
  it('分けた区間も、もとのコードが変わっていなければ残る', () => {
    const s0 = load('C Am F G');
    const s = run(s0, { type: 'split', id: s0.project!.segments[1].id, at: BAR + 960 }, { type: 'rename', id: s0.project!.segments[1].id, chord: parseChord('Am7') });
    const p = merge(s, 'Dm C Am F G').project!;
    expect(names(p)).toEqual(['Dm', 'C', 'Am7', 'Am', 'F', 'G']);
    expect(p.segments.map((x) => x.start / BAR)).toEqual([0, 1, 2, 2.5, 3, 4]);
    tidy(p);
  });
  it('コードのない MIDI では、曲を変えない', () => {
    const s = prepared();
    const t = merge(s, '- -');
    expect(t.project).toBe(s.project);
    expect(t.notice).toContain('見つかりません');
  });
});

describe('MIDI の追加読み込み(選んだ位置)', () => {
  it('空白に一部分だけの MIDI を入れる', () => {
    const s = run(prepared(), { type: 'insertBlank', at: 2 * BAR, length: 2 * BAR }, { type: 'merge-midi', song: song('- - Dm Em C'), mode: 'part' });
    const p = s.project!;
    expect(names(p)).toEqual(['C', 'Am7', 'Dm', 'Em', 'F', 'G']);
    expect(p.pins[p.segments[0].id].frets).toBe('x35553');
    expect(p.styleRanges[0]).toMatchObject({ start: 4 * BAR, end: 5 * BAR });
    expect(s.notice).toContain('入りきらない 4 個');
    tidy(p);
  });
  it('空白の方が長ければ、残りは空白のままにする', () => {
    const p = run(prepared(), { type: 'insertBlank', at: 2 * BAR, length: 2 * BAR }, { type: 'merge-midi', song: song('Dm'), mode: 'part' }).project!;
    expect(names(p)).toEqual(['C', 'Am7', 'Dm', '-', 'F', 'G']);
    tidy(p);
  });
});

describe('作業ファイル', () => {
  it('保存して開くと、同じ内容と押さえ方に戻る', () => {
    const p = run(prepared(), { type: 'insertBlank', at: BAR, length: 240 }).project!;
    const { project, repinned } = openWork(encodeWork(p, planOf(p)), planOf);
    expect([project, repinned]).toEqual([JSON.parse(JSON.stringify(p)), 0]);
  });
  it('おすすめの選び方が変わっても、保存したときの形で開く', () => {
    const p = run(INITIAL, { type: 'load', song: sampleSong(SAMPLES[0]) }).project!;
    const items = planOf(p);
    const other = formatFrets(items[1].choices.find((v) => v !== items[1].voicing)!.frets);
    const text = JSON.parse(encodeWork(p, items));
    text.used[p.segments[1].id].frets = other;
    const { project, repinned } = openWork(JSON.stringify(text), planOf);
    expect([fretsOf(project)[1], repinned > 0]).toEqual([other, true]);
  });
  it('違うファイルは、理由を添えて断る', () => {
    for (const bad of ['', '{}', '{"app":"x"}', '{"app":"chord-voicing-changer","version":1}', encode(load('C').project!).replace('"version":2', '"version":99')]) {
      expect(() => openWork(bad, planOf)).toThrow(WorkFileError);
    }
  });
});
