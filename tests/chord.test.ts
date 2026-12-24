import { describe, expect, it } from 'vitest';
import { analyze, makeSegment, mergeAnalysis, mergeWithNext, moveStart, splitSegment } from '../src/core/chord/segment';
import { identify } from '../src/core/chord/identify';
import { QUALITIES, chordPcs, formatChord, parseChord, sameChord } from '../src/core/chord/qualities';
import { SAMPLES, sampleSong } from '../src/core/samples';
import { autoSpelling, noteName } from '../src/core/noteName';
import type { Note, Song } from '../src/core/types';

const name = (...n: number[]) => formatChord(identify(n).chosen);
const names = (...n: number[]) => identify(n).candidates.map((c) => formatChord(c));
const song = (notes: [number, number, number][]): Song => {
  const list: Note[] = notes.map(([midi, start, end]) => ({ midi, start, end, velocity: 80 })).sort((a, b) => a.start - b.start);
  return { name: '', ppq: 480, tempos: [], timeSigs: [], keySigs: [], tracks: [{ id: 'a', name: '', channel: 0, isDrum: false, notes: list }], endTick: 0 };
};
const block = (midis: number[], start: number, end: number) => midis.map((m): [number, number, number] => [m, start, end]);
const show = (s: Song) => analyze(s, ['a']).map((x) => [formatChord(x.chosen), x.start, x.end]);

describe('コード名', () => {
  it('すべての種類が、12 のルートで候補に入る', () => {
    for (const q of QUALITIES) for (let r = 0; r < 12; r++) {
      const notes = [48 + r, ...q.tones.filter((t) => t).map((t) => 60 + r + t)];
      expect(identify(notes).candidates.some((c) => c.root === r && c.quality === q.id && c.bass === undefined), `${q.id} ${r}`).toBe(true);
    }
  });
  it('よくある形', () => {
    expect(name(48, 52, 55)).toBe('C');
    expect(name(47, 55, 62, 67)).toBe('G/B');
    expect(name(42, 57, 62, 69)).toBe('D/F#');
    expect(name(48, 64, 70)).toBe('C7');
    expect(name(48, 64, 71)).toBe('Cmaj7');
    expect(name(48, 55, 60)).toBe('C5');
    expect(names(43, 57, 60, 65)).toEqual(expect.arrayContaining(['G9sus4', 'F/G']));
    expect(name(41, 60, 64, 67, 69)).toBe('Fmaj9');
    expect(name(43, 53, 59, 64)).toBe('G13');
  });
  it('構成音が同じコードは、最低音で選び、もう一方も候補に残す', () => {
    expect(name(45, 60, 64, 67)).toBe('Am7');
    expect(names(45, 60, 64, 67)).toContain('C6/A');
    expect(name(48, 57, 64, 67)).toBe('C6');
    expect(names(48, 57, 64, 67)).toContain('Am7/C');
  });
  it('判断できないものは不明', () => {
    expect(name(60)).toBe('不明');
    expect(name(60, 61, 62, 63)).toBe('不明');
  });
  it('文字から読み取り、同じ文字に戻る', () => {
    for (const q of QUALITIES) for (const root of ['C', 'F#', 'Bb']) for (const bass of ['', '/E']) {
      const text = `${root}${q.symbol}${bass}`;
      expect(formatChord(parseChord(text)), text).toBe(text);
    }
    expect(parseChord('CM7')).toEqual({ root: 0, quality: 'maj7' });
    expect(parseChord('C/C')).toEqual({ root: 0, quality: 'maj' });
    expect(parseChord('H7')).toBeNull();
    expect(chordPcs(parseChord('C/D')!).sort()).toEqual([0, 2, 4, 7].sort());
  });
  it('音名とシャープ・フラット', () => {
    expect([60, 48, 94].map((n) => noteName(n, 'sharp'))).toEqual(['C3', 'C2', 'A#5']);
    expect(autoSpelling([{ tick: 0, key: -3, scale: 0 }], [])).toBe('flat');
    const eMajor = [52, 54, 56, 57, 59, 61, 63].map((midi, i) => ({ midi, start: i, end: i + 1, velocity: 1 }));
    expect(autoSpelling([{ tick: 0, key: 0, scale: 0 }], eMajor)).toBe('sharp');
  });
});

describe('区間の分け方', () => {
  it('サンプルのコード名が正しく出る', () => {
    for (const s of SAMPLES) {
      const got = analyze(sampleSong(s), ['1:0']);
      // 続けて同じコードが出るサンプルでは、高さが大きく変わらない限り 1 つにまとまる
      const want = s.steps.filter(([n], i) => !(s.id === 'rising' && i === 4) && (i === 0 || s.steps[i - 1][0] !== n || s.id === 'rising')).map(([n]) => n);
      const gotNames = got.map((g) => formatChord(g.chosen));
      if (s.id === 'rising') expect(gotNames).toEqual(['C', 'F', 'G', 'C', 'C', 'F/C', 'G/D', 'C/E']);
      else expect(gotNames).toEqual(want);
    }
  });
  it('タイミングのずれは同時とみなす', () => {
    expect(show(song([[48, 0, 950], [52, 20, 960], [55, 45, 955], ...block([53, 57, 60], 970, 1900)]))).toEqual([['C', 0, 970], ['F', 970, 1900]]);
  });
  it('少し重なって弾いた和音(レガート)を混ぜない', () => {
    expect(show(song([...block([48, 52, 55], 0, 1000), ...block([53, 57, 60], 960, 1900)]))).toEqual([['C', 0, 960], ['F', 960, 1900]]);
  });
  it('同じコードの弾き直しはまとめ、高さが大きく変われば分ける', () => {
    expect(show(song([...block([48, 52, 55], 0, 400), ...block([48, 52, 55], 480, 900)]))).toEqual([['C', 0, 900]]);
    expect(show(song([...block([48, 52, 55], 0, 480), ...block([60, 64, 67], 480, 900)]))).toHaveLength(2);
  });
  it('ばらして弾き始めた和音と、一部だけの弾き直し', () => {
    expect(show(song([[48, 0, 960], [52, 70, 960], [55, 140, 960]]))).toEqual([['C', 0, 960]]);
    expect(show(song([...block([48, 52, 55, 60], 0, 480), ...block([55, 60], 480, 960)]))).toEqual([['C', 0, 960]]);
    expect(show(song([[48, 0, 1900], ...block([60, 64, 67], 480, 1900)]))).toEqual([['C', 0, 1900]]);
  });
  it('休みがあっても、次のコードの頭まで続く', () => {
    const [a] = analyze(song([...block([48, 52, 55], 0, 240), ...block([53, 57, 60], 960, 1200)]), ['a']);
    expect([a.end, a.sourceEnd]).toEqual([960, 240]);
  });
});

describe('手直し', () => {
  const s = song([...block([48, 52, 55], 0, 960), ...block([53, 57, 60], 960, 1920)]);
  const notes = s.tracks[0].notes;
  const base = analyze(s, ['a']);
  const connected = (list: typeof base) => { for (let i = 1; i < list.length; i++) expect(list[i].start).toBe(list[i - 1].end); };

  it('分割と結合', () => {
    const split = splitSegment(base, base[0].id, 480, notes, 60);
    expect(split.map((x) => [formatChord(x.chosen), x.start, x.end])).toEqual([['C', 0, 480], ['C', 480, 960], ['F', 960, 1920]]);
    connected(split);
    const merged = mergeWithNext(split, split[0].id);
    expect(merged.map((x) => [x.start, x.end])).toEqual([[0, 960], [960, 1920]]);
  });
  it('分割しても、直したコード名を引き継ぐ', () => {
    const renamed = base.map((x, i) => (i ? x : { ...x, chosen: parseChord('Cadd9'), edited: true }));
    expect(splitSegment(renamed, base[0].id, 480, notes, 60).slice(0, 2).map((x) => formatChord(x.chosen))).toEqual(['Cadd9', 'Cadd9']);
  });
  it('開始位置の変更で、前後がつながったまま', () => {
    connected(moveStart(base, base[1].id, 700));
    expect(moveStart(base, base[1].id, 99999)[1].start).toBe(1919);
    expect(moveStart(base, base[1].id, -5)[1].start).toBe(1);
  });
  it('解析し直しても、直した区間は残る', () => {
    const edited = { ...makeSegment(400, 1200, notes), chosen: parseChord('Dm7')!, edited: true };
    const out = mergeAnalysis(base, [edited]);
    connected(out);
    expect(out.map((x) => [x.start, x.end])).toEqual([[0, 400], [400, 1200], [1200, 1920]]);
    expect(sameChord(out[1].chosen, parseChord('Dm7'))).toBe(true);
    expect(new Set(out.map((x) => x.id)).size).toBe(3);
  });
});
