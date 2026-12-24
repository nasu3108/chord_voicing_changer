import { describe, expect, it } from 'vitest';
import { QUALITIES, bassPc, chordPcs, fifthOf, getQuality, parseChord } from '../src/core/chord/qualities';
import { makePlan, type PlanInput } from '../src/core/engine';
import { applyStyle, clearStyle, resizeStyle, styleAt } from '../src/core/style/ranges';
import type { Note, StyleRange, VoicingSettings } from '../src/core/types';
import { DEFAULT_CONFIG, DEFAULT_PROFILE, DEFAULT_VOICING_SETTINGS, pc } from '../src/core/types';
import { MOVABLE_SHAPES, OPEN_SHAPES, basicShapesFor, formatFrets, parseFrets } from '../src/core/voicing/basicShapes';
import { moveCost } from '../src/core/voicing/cost';
import { fingering } from '../src/core/voicing/fingering';
import { generateVoicings, notesOf } from '../src/core/voicing/generate';
import { applyRange, outputShift } from '../src/core/voicing/range';
import { bestPath } from '../src/core/voicing/recommend';
import { octaves, powerChords } from '../src/core/voicing/techniques';

const S = DEFAULT_VOICING_SETTINGS;
const src = (...midis: number[]): Note[] => midis.map((midi) => ({ midi, start: 0, end: 480, velocity: 80 }));
const seg = (id: string, chord: string, i: number, ...midis: number[]): PlanInput['segments'][number] =>
  ({ id, start: i * 480, chosen: parseChord(chord), sourceNotes: src(...midis) });
const plan = (segments: PlanInput['segments'], settings: Partial<VoicingSettings> = {}, styleRanges: StyleRange[] = [], pins = {}) =>
  makePlan({ segments, styleRanges, pins, settings: { ...S, ...settings } });
const frets = (p: ReturnType<typeof plan>) => p.map((x) => (x.voicing ? formatFrets(x.voicing.frets) : null));
const free = { ...DEFAULT_PROFILE, lowNotePolicy: 'octaveUp' as const };

describe('基本の形', () => {
  it('仕様の基準の例と同じ音になる', () => {
    for (const [f, notes] of [
      ['x32010', [48, 52, 55, 60, 64]], ['x02010', [45, 52, 55, 60, 64]],
      ['320001', [43, 47, 50, 55, 59, 65]], ['133211', [41, 48, 53, 57, 60, 65]],
    ] as const) expect(notesOf(parseFrets(f), DEFAULT_CONFIG)).toEqual(notes);
  });
  it('53 個すべてが、構成音だけ・最低音がルート・4 本の指で押さえられる', () => {
    const all = [...OPEN_SHAPES, ...MOVABLE_SHAPES];
    expect([OPEN_SHAPES.length, MOVABLE_SHAPES.length]).toEqual([25, 28]);
    for (const s of all) {
      const label = `${s.quality} ${formatFrets(s.frets)}`;
      const notes = notesOf(s.frets, DEFAULT_CONFIG);
      const tones = chordPcs({ root: s.root, quality: s.quality });
      expect(notes.every((n) => tones.includes(pc(n))), label).toBe(true);
      expect(pc(notes[0]), label).toBe(s.root);
      expect(fingering(s.frets), label).not.toBeNull();
      // 省かれているのは 5 度だけ
      const missing = tones.filter((t) => !notes.some((n) => pc(n) === t));
      expect(missing.every((t) => t === pc(s.root + 7)), label).toBe(true);
    }
  });
  it('動かして使う形は、ずらしても同じ種類のコードになる', () => {
    for (let r = 0; r < 12; r++) for (const s of basicShapesFor(r, 'm7', 15)) {
      expect(pc(notesOf(s.frets, DEFAULT_CONFIG)[0])).toBe(r);
    }
    expect(basicShapesFor(5, 'maj', 15).map((s) => formatFrets(s.frets))).toContain('133211');
  });
  it('表記の往復', () => {
    for (const t of ['x32010', 'x-10-12-12-12-10', '8-10-10-9-8-8']) expect(formatFrets(parseFrets(t))).toBe(t);
  });
});

describe('指の判定', () => {
  it.each([['133211', 4], ['x35553', 4], ['x02220', 3], ['355433', 4], ['xx0222', 3], ['x32333', 3], ['000000', 0]])('%s は %i 本', (f, n) => {
    expect(fingering(parseFrets(f))!.fingers).toBe(n);
  });
  it.each(['x12345', '1x5xxx', '123412', '135135'])('%s は押さえられない', (f) => expect(fingering(parseFrets(f))).toBeNull());
  it('セーハの下に開放弦がある形は、セーハとみなさない', () => {
    expect(fingering(parseFrets('220222'))).toBeNull();
  });
});

describe('計算で作る形', () => {
  const chords = QUALITIES.flatMap((q) => Array.from({ length: 12 }, (_, root) => ({ root, quality: q.id })));
  const slashes = ['G/B', 'D/F#', 'C/G', 'C/E', 'C/D', 'F/G', 'Am7/G', 'Bb/C', 'E7/G#', 'Dm7/G', 'C/Bb'].map((t) => parseChord(t)!);
  it('全種類・全ルートと分数コードで、条件を守る形が必ずある', () => {
    for (const c of [...chords, ...slashes]) {
      const list = generateVoicings(c, DEFAULT_CONFIG);
      const label = JSON.stringify(c);
      expect(list.length, label).toBeGreaterThan(0);
      const tones = chordPcs(c);
      const q = getQuality(c.quality);
      const essential = q.tones.filter((t) => [3, 4, 10, 11].includes(t)).map((t) => pc(c.root + t));
      for (const v of list) {
        const f = `${label} ${formatFrets(v.frets)}`;
        const pcs = v.notes.map(pc);
        if (!pcs.every((p) => tones.includes(p)) || pcs[0] !== bassPc(c)) throw new Error(`構成音かベース音が違う: ${f}`);
        if (!essential.every((p) => pcs.includes(p))) throw new Error(`3 度か 7 度がない: ${f}`);
        if (!fingering(v.frets)) throw new Error(`押さえられない: ${f}`);
        if (v.notes.length < (q.tones.length === 2 ? 2 : 3)) throw new Error(`音が少ない: ${f}`);
      }
    }
  });
  it('分数コードと 13th の代表例', () => {
    const list = (t: string) => generateVoicings(parseChord(t)!, DEFAULT_CONFIG).map((v) => formatFrets(v.frets));
    expect(list('G/B')).toContain('x20003');
    expect(list('D/F#')).toContain('200232');
    expect(list('C6')).toContain('x32210');
    expect(list('G13')).toContain('3x345x');
  });
  it('チューニングを変えても、構成音だけで作る', () => {
    const config = { ...DEFAULT_CONFIG, openNotes: [38, 45, 50, 55, 59, 64] };
    const list = generateVoicings(parseChord('D')!, config);
    expect(list.every((v) => v.origin === 'computed' && v.notes.every((n) => [2, 6, 9].includes(pc(n))))).toBe(true);
    expect(list.map((v) => formatFrets(v.frets))).toContain('000232');
  });
});

describe('演奏範囲の扱い', () => {
  const g = parseChord('G')!;
  const G = generateVoicings(g, DEFAULT_CONFIG);
  it('ルートを保つ: 範囲に収まる形だけ', () => {
    const r = applyRange(G, DEFAULT_PROFILE, 7);
    expect(r.every((v) => v.notes[0] >= 48 && pc(v.notes[0]) === 7 && !v.dropped.length)).toBe(true);
    expect(r.map((v) => formatFrets(v.frets))).toContain('xx5433');
  });
  it('低音だけ省く: 形はそのまま、省いた音を記録する', () => {
    const v = applyRange(G, { ...DEFAULT_PROFILE, lowNotePolicy: 'dropLow' }, 7).find((x) => formatFrets(x.frets) === '320003')!;
    expect([v.notes, v.dropped, v.bassChanged]).toEqual([[50, 55, 59, 67], [43, 47], true]);
  });
  it('1 オクターブ上げる: すべて使えて、出力の高さが変わる', () => {
    expect(applyRange(G, free, 7).map((v) => formatFrets(v.frets))).toContain('320003');
    expect(outputShift(free)).toBe(12);
  });
  it('演奏範囲の下限を下げても、36〜47 は通さない', () => {
    const wide = { ...DEFAULT_PROFILE, low: 20 };
    for (const policy of ['keepRoot', 'dropLow'] as const) {
      expect(applyRange(G, { ...wide, lowNotePolicy: policy }, 7).flatMap((v) => v.notes).every((n) => n > 47)).toBe(true);
    }
  });
  it('同時に鳴らす音の数の上限を守る', () => {
    expect(applyRange(G, { ...DEFAULT_PROFILE, maxNotes: 4 }, 7).every((v) => v.notes.length <= 4)).toBe(true);
  });
});

describe('おすすめ', () => {
  it('動的計画法の結果が、総当たりの最小と一致する', () => {
    const layers = ['C', 'Am7', 'F', 'G7', 'Em'].map((c, k) => generateVoicings(parseChord(c)!, DEFAULT_CONFIG)
      .slice(0, 5).map((voicing, i) => ({ voicing, cost: ((i * 7 + k * 3) % 5) * 0.4 })));
    const total = (p: number[]) => p.reduce((s, j, i) => s + layers[i][j].cost + (i ? moveCost(layers[i - 1][p[i - 1]].voicing, layers[i][j].voicing) : 0), 0);
    let best = Infinity;
    const walk = (p: number[]) => {
      if (p.length === layers.length) { best = Math.min(best, total(p)); return; }
      layers[p.length].forEach((_, j) => walk([...p, j]));
    };
    walk([]);
    expect(total(bestPath(layers, moveCost) as number[])).toBeCloseTo(best);
  });
  it('仕様の「音域の合わせ方」の例(エレキ・アコギとも)', () => {
    for (const guitar of ['electric', 'acoustic'] as const) {
      const at = (top: number) => frets(plan([seg('a', 'C', 0, top)], { guitar }))[0];
      expect([at(64), at(72)]).toEqual(['x32010', '8-10-10-9-8-8']);
    }
    expect(frets(plan([seg('a', 'C', 0, 67)]))).toEqual(['x35553']);
  });
  it('元の和音が高くなると、ポジションも上がる', () => {
    const pos = [60, 67, 72, 76].map((t) => Math.max(...plan([seg('a', 'C', 0, t)])[0].voicing!.notes));
    expect(pos).toEqual([...pos].sort((a, b) => a - b));
  });
  it('固定した形を守り、前後を合わせて計算し直す', () => {
    const segs = [seg('a', 'C', 0, 67), seg('b', 'Dm', 1, 69), seg('c', 'C', 2, 67)];
    const pinned = plan(segs, {}, [], { b: { frets: 'x-x-12-14-15-13', technique: 'chord' } });
    expect(frets(pinned)[1]).toBe('x-x-12-14-15-13');
    expect(pinned.map((p) => p.pinned)).toEqual([false, true, false]);
    const lost = plan(segs, {}, [], { b: { frets: 'x32010', technique: 'chord' } })[1];
    expect([lost.pinned, lost.pinLost]).toEqual([false, true]);
  });
  it('「不明」が途中にあっても止まらない', () => {
    const p = plan([seg('a', 'C', 0, 64), { ...seg('b', 'C', 1, 60), chosen: null }, seg('c', 'F', 2, 65)]);
    expect(p.map((x) => !!x.voicing)).toEqual([true, false, true]);
  });
  it('候補は鳴る音がすべて違い、使っている形を含む', () => {
    for (const x of plan([seg('a', 'Am7', 0, 67), seg('b', 'D9', 1, 66), seg('c', 'G/B', 2, 67)])) {
      const keys = [...x.choices, ...x.others].map((v) => v.notes.join());
      expect(new Set(keys).size).toBe(keys.length);
      expect(x.choices).toContain(x.voicing);
      expect(x.choices.length).toBeGreaterThan(2);
    }
  });
});

describe('エレキとアコギ', () => {
  it('同じ進行で、アコギは開放弦の形、エレキは動かして使う形が増える', () => {
    const segs = ['C', 'Dm7', 'G7', 'Cmaj7', 'Am7', 'Fmaj7'].map((c, i) => seg(String(i), c, i, 67));
    const opens = (guitar: 'electric' | 'acoustic') => plan(segs, { guitar, profile: free }).filter((p) => p.voicing!.frets.includes(0)).length;
    expect(opens('acoustic')).toBeGreaterThan(opens('electric'));
  });
  it('アコギは 12 フレットまで', () => {
    const p = plan([seg('a', 'C', 0, 84)], { guitar: 'acoustic' })[0];
    expect(p.choices.every((v) => v.frets.every((f) => f === null || f <= 12))).toBe(true);
  });
  it('範囲だけギターの種類を変えられる', () => {
    const segs = [seg('a', 'C', 0, 67), seg('b', 'C', 1, 67)];
    expect(plan(segs, {}, [{ start: 480, end: 960, technique: 'chord', guitar: 'acoustic' }]).map((p) => p.guitar)).toEqual(['electric', 'acoustic']);
  });
});

describe('パワーコードとオクターブ奏法', () => {
  it('仕様の形になる', () => {
    const p = (c: string, n: 2 | 3 = 3) => powerChords(parseChord(c)!, DEFAULT_CONFIG, n).map((v) => formatFrets(v.frets));
    expect(p('G')).toContain('355xxx');
    expect(p('C')).toContain('x355xx');
    expect(p('F')).toContain('xx356x');
    expect(p('E')).toContain('022xxx');
    expect(p('G', 2)).toContain('35xxxx');
    const o = (n: number) => octaves(n, DEFAULT_CONFIG).map((v) => formatFrets(v.frets));
    expect(o(7)).toContain('3x5xxx');
    expect(o(0)).toContain('x3x5xx');
    expect(o(5)).toContain('xx3x6x');
    expect(o(10)).toContain('xxx3x6');
  });
  it('全種類・全ルートで、音程が正しく、範囲に収まる形がある', () => {
    for (const q of QUALITIES) for (let root = 0; root < 12; root++) {
      const c = { root, quality: q.id };
      const power = applyRange(powerChords(c, DEFAULT_CONFIG, 3), DEFAULT_PROFILE, root);
      const oct = applyRange(octaves(root, DEFAULT_CONFIG), DEFAULT_PROFILE, root);
      expect(power.length * oct.length, `${root}${q.id}`).toBeGreaterThan(0);
      for (const v of power) expect(v.notes.map((n) => n - v.notes[0])).toEqual([0, fifthOf(q.id), 12]);
      for (const v of oct) expect(v.notes[1] - v.notes[0]).toBe(12);
    }
    expect([fifthOf('dim'), fifthOf('m7b5'), fifthOf('aug'), fifthOf('sus4')]).toEqual([6, 6, 8, 7]);
  });
  it('指定した範囲だけに効き、外のコードは変わらない', () => {
    const segs = ['E', 'G/B', 'A', 'C'].map((c, i) => seg(String(i), c, i, 48, 64));
    const p = plan(segs, {}, [{ start: 480, end: 1440, technique: 'power' }]);
    expect(p.map((x) => x.technique)).toEqual(['chord', 'power', 'power', 'chord']);
    expect(p.map((x) => x.bassIgnored)).toEqual([false, true, false, false]);
    expect(pc(p[1].voicing!.notes[0])).toBe(7);
  });
  it('オクターブ奏法で、元の和音の最高音をなぞれる', () => {
    const p = plan([seg('a', 'C', 0, 48, 64, 67), seg('b', 'C', 1, 48, 64, 72)], { octaveTarget: 'top' }, [{ start: 0, end: 960, technique: 'octave' }]);
    expect(p.map((x) => x.voicing!.notes.at(-1))).toEqual([67, 72]);
  });
});

describe('範囲の編集', () => {
  const P = { technique: 'power' } as const;
  const O = { technique: 'octave' } as const;
  it('あとから指定した方で上書きし、重ならない', () => {
    let r = applyStyle([], 0, 100, P);
    r = applyStyle(r, 40, 60, O);
    expect(r.map((x) => [x.start, x.end, x.technique])).toEqual([[0, 40, 'power'], [40, 60, 'octave'], [60, 100, 'power']]);
    expect(applyStyle(r, 40, 60, P)).toEqual([{ start: 0, end: 100, technique: 'power' }]);
    expect(clearStyle(r, 20, 80).map((x) => [x.start, x.end])).toEqual([[0, 20], [80, 100]]);
  });
  it('ギターの種類と奏法は、別々に重ねられる', () => {
    const r = applyStyle(applyStyle([], 0, 100, P), 50, 150, { guitar: 'acoustic' });
    expect(r).toEqual([
      { start: 0, end: 50, technique: 'power' }, { start: 50, end: 100, technique: 'power', guitar: 'acoustic' },
      { start: 100, end: 150, technique: 'chord', guitar: 'acoustic' },
    ]);
  });
  it('端を動かす', () => {
    const r = [{ start: 0, end: 40, ...P }, { start: 60, end: 100, ...O }];
    expect(resizeStyle(r, 0, 0, 80).map((x) => [x.start, x.end, x.technique])).toEqual([[0, 80, 'power'], [80, 100, 'octave']]);
    expect(resizeStyle(r, 1, 80, 100).map((x) => [x.start, x.end])).toEqual([[0, 40], [80, 100]]);
    expect([styleAt(r, 39)?.technique, styleAt(r, 40), styleAt(r, 60)?.technique]).toEqual(['power', undefined, 'octave']);
  });
});
