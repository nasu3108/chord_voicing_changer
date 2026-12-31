import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { pluck } from '../src/audio/string';
import { parseChord } from '../src/core/chord/qualities';
import { SAMPLES, sampleSong } from '../src/core/samples';
import { decode, encode } from '../src/storage/project';
import { QUALITIES } from '../src/core/chord/qualities';
import { QUALITY_GROUPS } from '../src/ui/ChordEditor';
import { LICENSES } from '../src/ui/licenses';
import { INITIAL, reducer, type Action, type State } from '../src/ui/state';

const run = (...actions: Action[]): State => actions.reduce(reducer, reducer(INITIAL, { type: 'load', song: sampleSong(SAMPLES[0]) }));

describe('画面の状態', () => {
  const base = run();
  const [a, b] = base.project!.segments;
  it('解析の設定を変えても、手直し・固定・奏法の範囲が残る', () => {
    const s = run(
      { type: 'restore', project: base.project! },
      { type: 'select', from: 2, to: 3 }, { type: 'style', patch: { technique: 'power' } },
      { type: 'rename', id: a.id, chord: parseChord('Cadd9') },
      { type: 'pin', id: b.id, pin: { frets: 'xx5433', technique: 'chord' } },
      { type: 'analysis', patch: { registerJump: 3 } },
    );
    expect(s.project!.segments[0].chosen).toEqual(parseChord('Cadd9'));
    expect(s.project!.pins[b.id]).toBeDefined();
    expect(s.project!.segments.some((x) => x.id === b.id)).toBe(true);
    expect(s.project!.styleRanges).toEqual([{ start: 3840, end: 7680, technique: 'power' }]);
  });
  it('奏法を変えて使えなくなった固定は外し、知らせる', () => {
    const s = run(
      { type: 'restore', project: base.project! },
      { type: 'pin', id: a.id, pin: { frets: 'x32010', technique: 'chord' } },
      { type: 'style', patch: { technique: 'octave' } },
    );
    expect([s.project!.pins, s.notice]).toEqual([{}, expect.stringContaining('固定を外しました')]);
    const back = reducer(s, { type: 'undo' });
    expect(back.project!.pins[a.id].frets).toBe('x32010');
    expect(reducer(back, { type: 'redo' }).project).toEqual(s.project);
  });
  it('区間の始まりを動かすと、そこに端がある奏法の範囲も動く', () => {
    const s = run(
      { type: 'restore', project: base.project! }, { type: 'select', from: 1 }, { type: 'style', patch: { technique: 'power' } },
      { type: 'moveStart', id: b.id, start: b.start - 120 },
    );
    expect(s.project!.styleRanges[0].start).toBe(b.start - 120);
  });
});

describe('保存', () => {
  const project = run({ type: 'style', patch: { technique: 'power' } }).project!;
  it('往復で同じ内容に戻る', () => expect(decode(encode(project))).toEqual(project));
  it('壊れた内容や、知らない版は読み込まない', () => {
    const text = encode(project);
    for (const bad of ['', '{', 'null', '{"version":1}', text.slice(0, -20), text.replace('"version":2', '"version":0'), text.replace('"quality":"maj"', '"quality":"zzz"')]) {
      expect(decode(bad)).toBeNull();
    }
  });
});

it('ストラムがなかったころの保存内容も開ける', () => {
  const { strums, strumRanges, strumOutput, ...old } = run().project!;
  expect(decode(JSON.stringify({ version: 1, project: old }))).toEqual({ ...old, strums, strumRanges, strumOutput });
});

it('試聴の弦の音は、正しい高さで鳴る', () => {
  const rate = 44100;
  for (const midi of [40, 52, 64, 76]) {
    const w = pluck(midi, rate, 0.55, 0.6).slice(4000, 16000);
    const f = 440 * 2 ** ((midi - 69) / 12);
    // 正しい周期の前後で自己相関が最大になる位置を、10 周期ぶんで調べる
    const corr = (lag: number) => { let s = 0; for (let i = 0; i + lag < 11000; i++) s += w[i] * w[i + lag]; return s; };
    const want = (rate / f) * 10;
    let best = Math.round(want * 0.97);
    for (let l = best; l < want * 1.03; l++) if (corr(l) > corr(best)) best = l;
    expect(Math.abs(1200 * Math.log2(best / want)), `MIDI ${midi}`).toBeLessThan(8);
  }
});

it('配布物に入るライブラリのライセンスが、すべて載っている', () => {
  const read = (p: string) => JSON.parse(readFileSync(p, 'utf8'));
  const need = new Set<string>();
  const visit = (name: string) => {
    if (need.has(name)) return;
    need.add(name);
    Object.keys(read(`node_modules/${name}/package.json`).dependencies ?? {}).forEach(visit);
  };
  Object.keys(read('package.json').dependencies).forEach(visit);
  expect(LICENSES.map((l) => l.name).sort()).toEqual([...need].sort());
  for (const l of LICENSES) expect(l.text).toMatch(/copyright/i);
});

it('コードを変えるボタンに、登録したすべての種類がある', () => {
  expect(QUALITY_GROUPS.flatMap(([, ids]) => ids).sort()).toEqual(QUALITIES.map((q) => q.id).sort());
});
