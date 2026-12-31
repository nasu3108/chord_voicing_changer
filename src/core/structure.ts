import type { Note, Segment, Song, StyleRange } from './types';
import { newSegmentId } from './chord/segment';
import type { StrumRange } from './strum';
import { listBars } from './timeline';

export interface Structure { song: Song; segments: Segment[]; styleRanges: StyleRange[]; strumRanges: StrumRange[] }

/** その位置の小節の 1/8 の長さ(tick) */
export function eighthOfBar(song: Pick<Song, 'ppq' | 'timeSigs'>, tick: number): number {
  const sig = song.timeSigs.findLast((t) => t.tick <= tick);
  return (song.ppq * 4 * (sig ? sig.numerator / sig.denominator : 1)) / 8;
}

/** at に length の空白を入れ、それより後ろの音・テンポ・拍子・設定をすべて後ろへずらす */
export function insertBlank<T extends Structure>(p: T, at: number, length: number): { next: T; id: string } {
  const move = (t: number) => (t >= at ? t + length : t);
  const moveEnd = (t: number) => (t > at ? t + length : t);
  // 曲の頭にあるテンポと拍子は、空白にも効かせるために動かさない
  const event = <E extends { tick: number }>(list: E[]) => list.map((e) => (e.tick === 0 ? e : { ...e, tick: move(e.tick) }));
  const note = (n: Note): Note => (n.start >= at ? { ...n, start: n.start + length, end: n.end + length } : { ...n, end: Math.min(n.end, at) });
  const blank: Segment = {
    id: newSegmentId(), start: at, end: at + length, sourceEnd: at + length, sourceNotes: [], candidates: [], chosen: null, edited: true, blank: true,
  };
  const segments = p.segments.map((s): Segment => (s.start >= at
    ? { ...s, start: s.start + length, end: s.end + length, sourceEnd: s.sourceEnd + length, sourceNotes: s.sourceNotes.map((n) => ({ ...n, start: n.start + length, end: n.end + length })) }
    : { ...s, end: Math.min(s.end, at), sourceEnd: Math.min(s.sourceEnd, at) }));
  const { song } = p;
  return {
    id: blank.id,
    next: {
      ...p,
      song: {
        ...song, tempos: event(song.tempos), timeSigs: event(song.timeSigs), keySigs: event(song.keySigs), endTick: moveEnd(song.endTick),
        tracks: song.tracks.map((t) => ({ ...t, notes: t.notes.map(note) })),
      },
      segments: [...segments, blank].sort((a, b) => a.start - b.start),
      styleRanges: p.styleRanges.map((r) => ({ ...r, start: move(r.start), end: moveEnd(r.end) })),
      strumRanges: p.strumRanges.map((r) => ({ ...r, start: move(r.start), end: moveEnd(r.end), anchor: move(r.anchor) })),
    },
  };
}

/** 差し込んだ空白を取り除き、後ろを前へ詰める */
export function removeBlank<T extends Structure>(p: T, id: string): T {
  const b = p.segments.find((s) => s.id === id);
  if (!b?.blank) return p;
  const { start: at, end } = b;
  const move = (t: number) => (t >= end ? t - (end - at) : Math.min(t, at));
  const note = (n: Note): Note => ({ ...n, start: move(n.start), end: move(n.end) });
  const event = <E extends { tick: number }>(list: E[]) => list.map((e) => ({ ...e, tick: move(e.tick) }));
  const range = <R extends { start: number; end: number }>(r: R): R => ({ ...r, start: move(r.start), end: move(r.end) });
  return {
    ...p,
    song: {
      ...p.song, tempos: event(p.song.tempos), timeSigs: event(p.song.timeSigs), keySigs: event(p.song.keySigs), endTick: move(p.song.endTick),
      tracks: p.song.tracks.map((t) => ({ ...t, notes: t.notes.map(note).filter((n) => n.end > n.start) })),
    },
    segments: p.segments.filter((s) => s.id !== id).map((s) => ({ ...range(s), sourceEnd: move(s.sourceEnd), sourceNotes: s.sourceNotes.map(note) })),
    styleRanges: p.styleRanges.map(range).filter((r) => r.end > r.start),
    strumRanges: p.strumRanges.map((r) => ({ ...range(r), anchor: move(r.anchor) })).filter((r) => r.end > r.start),
  };
}

/** 分解能の違う曲を、ppq にそろえる */
export function rescaleSong(song: Song, ppq: number): Song {
  if (song.ppq === ppq) return song;
  const f = (t: number) => Math.round((t * ppq) / song.ppq);
  const event = <E extends { tick: number }>(list: E[]) => list.map((e) => ({ ...e, tick: f(e.tick) }));
  return {
    ...song, ppq, tempos: event(song.tempos), timeSigs: event(song.timeSigs), keySigs: event(song.keySigs), endTick: f(song.endTick),
    tracks: song.tracks.map((t) => ({ ...t, notes: t.notes.map((n) => ({ ...n, start: f(n.start), end: Math.max(f(n.start) + 1, f(n.end)) })) })),
  };
}

/** 一部分だけの MIDI の音を、曲の at の位置に置いたときのノート。at から limit までに収める */
export function placeNotes(notes: Note[], from: Pick<Song, 'ppq' | 'timeSigs'>, at: number, limit: number): { notes: Note[]; end: number; cut: number } {
  const first = Math.min(...notes.map((n) => n.start));
  const bars = listBars(from, Math.max(...notes.map((n) => n.end)));
  // 途中の小節から始まる MIDI は、最初の音がある小節の頭を at に合わせる
  const head = bars.findLast((b) => b.start <= first + from.ppq / 8)!.start;
  const moved = notes.map((n) => ({ ...n, start: Math.max(at, n.start - head + at), end: n.end - head + at }));
  const inside = moved.filter((n) => n.start < limit).map((n) => ({ ...n, end: Math.min(n.end, limit) }));
  return { notes: inside, end: Math.min(limit, bars.at(-1)!.end - head + at), cut: moved.length - inside.length };
}
