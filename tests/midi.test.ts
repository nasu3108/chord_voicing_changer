import { describe, expect, it } from 'vitest';
import { writeMidi } from 'midi-file';
import { CHECK_FILES, CHECK_SONG } from '../src/core/checkMidi';
import { MidiReadError, defaultTrackIds, readMidi } from '../src/core/midi/read';
import { writeSong } from '../src/core/midi/write';
import { SAMPLES, sampleSong } from '../src/core/samples';
import { barEndAt, listBars, secondsToTicks, ticksToSeconds } from '../src/core/timeline';

const raw = (format: 0 | 1 | 2, tracks: object[][], ppq = 480) =>
  new Uint8Array(writeMidi({ header: { format, numTracks: tracks.length, ticksPerBeat: ppq }, tracks } as never));
const on = (deltaTime: number, noteNumber: number, channel = 0) => ({ type: 'noteOn', deltaTime, noteNumber, velocity: 80, channel });
const off = (deltaTime: number, noteNumber: number, channel = 0) => ({ type: 'noteOff', deltaTime, noteNumber, velocity: 0, channel });
const eot = { type: 'endOfTrack', meta: true, deltaTime: 0 };

describe('MIDI の往復', () => {
  it('テンポ・拍子・調・PPQ・ノートが完全に一致する', () => {
    for (const ppq of [96, 480, 960]) {
      const song = sampleSong({
        ...SAMPLES[0],
        tempos: [{ tick: 0, usPerBeat: 200004 }, { tick: 777, usPerBeat: 454545 }, { tick: 5000, usPerBeat: 731707 }],
        timeSigs: [
          { tick: 0, numerator: 7, denominator: 8, metronome: 36, thirtyseconds: 8 },
          { tick: ppq * 14, numerator: 3, denominator: 4, metronome: 24, thirtyseconds: 8 },
          { tick: ppq * 20, numerator: 5, denominator: 32, metronome: 12, thirtyseconds: 8 },
        ],
        keySigs: [{ tick: 0, key: -3, scale: 1 }],
      }, ppq);
      const back = readMidi(writeSong(song, song.tracks[0].notes, 'テスト'));
      expect(back.ppq).toBe(ppq);
      expect(back.tempos).toEqual(song.tempos);
      expect(back.timeSigs).toEqual(song.timeSigs);
      expect(back.keySigs).toEqual(song.keySigs);
      expect(back.tracks[0].notes).toEqual(song.tracks[0].notes);
      expect(back.tracks[0].name).toBe('テスト');
    }
  });

  it('フォーマット 0 はチャンネルごとに分け、ドラムを初期値から除く', () => {
    const drums = Array.from({ length: 6 }, (_, i) => [on(0, 36 + i, 9), off(10, 36 + i, 9)]).flat();
    const song = readMidi(raw(0, [[on(0, 60), on(0, 64), on(0, 67), off(480, 60), off(0, 64), off(0, 67), ...drums, eot]]));
    expect(song.tracks.map((t) => [t.id, t.isDrum])).toEqual([['0:0', false], ['0:9', true]]);
    expect(defaultTrackIds(song)).toEqual(['0:0']);
  });

  it('同じ高さの連打と、終わりの記録がないノートを扱える', () => {
    const song = readMidi(raw(1, [[on(0, 60), off(100, 60), on(0, 60), off(100, 60), on(0, 64), { ...eot, deltaTime: 50 }]]));
    expect(song.tracks[0].notes.map((n) => [n.midi, n.start, n.end])).toEqual([[60, 0, 100], [60, 100, 200], [64, 200, 250]]);
  });
});

describe('読めないファイル', () => {
  const good = writeSong(sampleSong(SAMPLES[0]), sampleSong(SAMPLES[0]).tracks[0].notes, 'x');
  it.each([
    ['空', new Uint8Array(), /空/],
    ['MIDI でない', new TextEncoder().encode('hello world'), /MIDI ファイル/],
    ['途中で切れている', good.slice(0, 60), /切れて|壊れて/],
    ['ノートがない', raw(1, [[eot]]), /ノート/],
    ['フォーマット 2', raw(2, [[on(0, 60), off(9, 60), eot]]), /フォーマット 2/],
  ])('%s', (_, bytes, message) => {
    expect(() => readMidi(bytes)).toThrow(MidiReadError);
    expect(() => readMidi(bytes)).toThrow(message);
  });
  it('どこで切れても、想定外のエラーや停止を起こさない', () => {
    for (let i = 0; i < good.length; i++) {
      try { readMidi(good.slice(0, i)); } catch (e) { expect(e).toBeInstanceOf(MidiReadError); }
    }
  });
});

describe('時間軸', () => {
  const song = {
    ppq: 480, tempos: [{ tick: 0, usPerBeat: 500000 }, { tick: 960, usPerBeat: 1000000 }],
    timeSigs: [{ tick: 0, numerator: 3, denominator: 4, metronome: 24, thirtyseconds: 8 }, { tick: 2880, numerator: 4, denominator: 4, metronome: 24, thirtyseconds: 8 }],
  };
  it('小節', () => {
    expect(listBars(song, 3000).map((b) => [b.start, b.end])).toEqual([[0, 1440], [1440, 2880], [2880, 4800]]);
    expect(barEndAt(song, 1440)).toBe(1440);
    expect(barEndAt(song, 1441)).toBe(2880);
  });
  it('テンポの変化をまたぐ秒と tick の変換', () => {
    expect(ticksToSeconds(song, 1440)).toBeCloseTo(2);
    for (const t of [0, 500, 960, 2000]) expect(secondsToTicks(song, ticksToSeconds(song, t))).toBeCloseTo(t);
  });
});

it('確認用 MIDI には、キースイッチの範囲と演奏範囲外の音が入っていない', () => {
  for (const f of CHECK_FILES) {
    const notes = readMidi(writeSong(CHECK_SONG, f.notes, f.title)).tracks[0].notes;
    expect(notes).toHaveLength(f.notes.length);
    for (const n of notes) { expect(n.midi).toBeGreaterThanOrEqual(48); expect(n.midi).toBeLessThanOrEqual(94); }
  }
});
