import type { OutputSettings } from './convert';
import { DEFAULT_SEGMENT_OPTIONS, analyzeOnsets, type SegmentOptions } from './chord/segment';
import { barEndAt } from './timeline';
import type { Segment, Song, Track } from './types';
import { techniqueOf } from './voicing/match';

/** このツールが書き出したトラックの目印。高さを変えて書き出したときは「+12」などを付ける */
const MARK = 'Guitar Voicing';
export const outputTrackName = (shift: number) => (shift ? `${MARK} ${shift > 0 ? '+' : ''}${shift}` : MARK);
const markOf = (t: Track) => /Guitar Voicing(?: ([+-]12)(?!\d))?/.exec(t.name);
export const isOurs = (t: Track) => !t.isDrum && !!markOf(t);

/** 高さを変えて書き出した MIDI を、ギターとしての高さに戻す。shift は戻した分で、出力の設定に使う */
export function undoShift(song: Song): { song: Song; shift: -12 | 0 | 12 } {
  const track = song.tracks.find(isOurs);
  const shift = Number((track && markOf(track)![1]) ?? 0) as -12 | 0 | 12;
  if (!track || !shift) return { song, shift: 0 };
  const notes = track.notes.map((n) => ({ ...n, midi: n.midi - shift }));
  if (notes.some((n) => n.midi < 0 || n.midi > 127)) return { song, shift: 0 };
  return { song: { ...song, tracks: song.tracks.map((t) => (t === track ? { ...t, notes } : t)) }, shift };
}

/** 書き出した MIDI では 1 回の発音が 1 つのコードなので、まとめずに読む */
export function analyzeOurs(song: Song, trackIds: string[], options: SegmentOptions = DEFAULT_SEGMENT_OPTIONS): Segment[] {
  return analyzeOnsets(song, trackIds, options).map((s) => {
    const special = techniqueOf([...new Set(s.sourceNotes.map((n) => n.midi))].sort((a, b) => a - b));
    return special ? { ...s, chosen: special.chord } : s;
  });
}

const GAPS = [10, 30, 60, 120, 240, 480];
/** もう一度書き出したときに位置、長さ、強さが変わらないよう、元の書き出しの設定を推しはかる */
export function outputFor(song: Song, segments: Segment[], base: OutputSettings): OutputSettings {
  const rests = segments.slice(0, -1).map((s, i) => ((segments[i + 1].start - s.sourceEnd) * 480) / song.ppq);
  const min = Math.min(...rests);
  const end = segments.at(-1)?.sourceEnd ?? 0;
  const gap = GAPS.find((g) => Math.abs(g - min) <= 1);
  return {
    ...base, lead: 0, align: 0, velocity: 'source', gap: gap ?? base.gap,
    // すき間がそろっていないか、最後が小節の終わりまで伸びていなければ、休みを残して書き出したものとみなす
    keepRests: barEndAt(song, end) !== end || (rests.length > 0 && (gap === undefined || Math.max(...rests) - min > 1)),
  };
}
