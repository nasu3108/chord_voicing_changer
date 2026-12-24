import { parseMidi, type MidiData } from 'midi-file';
import { isOurs } from '../reimport';
import type { KeySigEvent, Note, Song, TempoEvent, TimeSigEvent, Track } from '../types';

/** 画面にそのまま出せる、日本語の理由を持つエラー */
export class MidiReadError extends Error {}

/** 曲名やトラック名は文字コードの決まりがないので、UTF-8、Shift_JIS の順に試す */
function decodeText(latin1: string): string {
  const bytes = Uint8Array.from(latin1, (c) => c.charCodeAt(0) & 0xff);
  for (const enc of ['utf-8', 'shift_jis']) {
    try {
      return new TextDecoder(enc, { fatal: true }).decode(bytes).replace(/\0/g, '').trim();
    } catch { /* 次の文字コードを試す */ }
  }
  return latin1;
}

function parse(bytes: Uint8Array): MidiData {
  if (bytes.length === 0) throw new MidiReadError('ファイルが空です。');
  if (String.fromCharCode(...bytes.slice(0, 4)) !== 'MThd') {
    throw new MidiReadError('MIDI ファイル(.mid)ではないようです。ファイルの先頭が MIDI の形式になっていません。');
  }
  let data: MidiData;
  try {
    data = parseMidi(bytes);
  } catch {
    throw new MidiReadError('ファイルが途中で切れているか、壊れています。書き出し直してから試してください。');
  }
  if (data.header.format === 2) {
    throw new MidiReadError('フォーマット 2 の MIDI ファイルには対応していません。フォーマット 0 か 1 で書き出してください。');
  }
  if (!data.header.ticksPerBeat) {
    throw new MidiReadError('時間の単位が秒(SMPTE)の MIDI ファイルには対応していません。拍を単位にして書き出してください。');
  }
  if (data.tracks.length < data.header.numTracks) {
    throw new MidiReadError('ファイルが途中で切れています。書き出し直してから試してください。');
  }
  return data;
}

export function readMidi(input: Uint8Array | ArrayBuffer, fileName = ''): Song {
  const data = parse(input instanceof Uint8Array ? input : new Uint8Array(input));
  const tempos: TempoEvent[] = [];
  const timeSigs: TimeSigEvent[] = [];
  const keySigs: KeySigEvent[] = [];
  const tracks: Track[] = [];
  let name = '';

  data.tracks.forEach((events, ti) => {
    let tick = 0;
    let trackName = '';
    const byChannel = new Map<number, Note[]>();
    const open = new Map<string, Note[]>();
    for (const e of events) {
      if (!Number.isFinite(e.deltaTime)) throw new MidiReadError('ファイルの時刻の情報が壊れています。');
      tick += e.deltaTime;
      switch (e.type) {
        case 'trackName': trackName ||= decodeText(e.text); break;
        case 'setTempo': if (e.microsecondsPerBeat > 0) tempos.push({ tick, usPerBeat: e.microsecondsPerBeat }); break;
        case 'timeSignature':
          if (e.numerator > 0) {
            timeSigs.push({
              tick, numerator: e.numerator, denominator: e.denominator,
              metronome: e.metronome, thirtyseconds: e.thirtyseconds,
            });
          }
          break;
        case 'keySignature': keySigs.push({ tick, key: e.key, scale: e.scale }); break;
        case 'noteOn': {
          if (!(e.noteNumber <= 127 && e.velocity <= 127)) {
            throw new MidiReadError('ファイルのノートの情報が壊れています。');
          }
          const note: Note = { midi: e.noteNumber, start: tick, end: -1, velocity: e.velocity };
          const list = byChannel.get(e.channel) ?? [];
          byChannel.set(e.channel, list);
          list.push(note);
          const key = `${e.channel}:${e.noteNumber}`;
          open.set(key, [...(open.get(key) ?? []), note]);
          break;
        }
        case 'noteOff': {
          const note = open.get(`${e.channel}:${e.noteNumber}`)?.shift();
          if (note) note.end = tick;
          break;
        }
        default: break;
      }
    }
    if (ti === 0) name = trackName;
    // 終わりの記録がないノートは、トラックの終わりまで鳴るものとして扱う
    for (const list of open.values()) for (const n of list) n.end = tick;
    for (const [channel, all] of [...byChannel].sort((a, b) => a[0] - b[0])) {
      const notes = all.filter((n) => n.end > n.start).sort((a, b) => a.start - b.start || a.midi - b.midi);
      if (!notes.length) continue;
      tracks.push({
        id: `${ti}:${channel}`, channel, isDrum: channel === 9, notes,
        name: trackName || `トラック ${ti + 1}`,
      });
    }
  });

  if (!tracks.length) throw new MidiReadError('この MIDI ファイルには、ノート(音)が入っていません。');
  const byTick = <T extends { tick: number }>(a: T, b: T) => a.tick - b.tick;
  return {
    name: fileName.replace(/\.midi?$/i, '') || name || '無題',
    ppq: data.header.ticksPerBeat!,
    tempos: tempos.sort(byTick), timeSigs: timeSigs.sort(byTick), keySigs: keySigs.sort(byTick),
    tracks,
    endTick: tracks.reduce((m, t) => t.notes.reduce((k, n) => Math.max(k, n.end), m), 0),
  };
}

/** 解析に使うトラックの初期値。このツールで書き出したトラックがあれば、それを使う。なければ、ドラムを除いた中で、同時に鳴る音が最も多いもの */
export function defaultTrackIds(song: Song): string[] {
  const melodic = song.tracks.filter((t) => !t.isDrum);
  if (!melodic.length) return [];
  const ours = melodic.find(isOurs);
  if (ours) return [ours.id];
  const score = (t: Track) => {
    const starts = new Map<number, number>();
    const step = Math.max(1, Math.round(song.ppq / 8));
    for (const n of t.notes) {
      const k = Math.round(n.start / step);
      starts.set(k, (starts.get(k) ?? 0) + 1);
    }
    return [...starts.values()].filter((c) => c >= 3).length;
  };
  return [melodic.reduce((a, b) => (score(b) > score(a) ? b : a)).id];
}
