import { writeMidi, type MidiEvent } from 'midi-file';
import type { Note, Song } from '../types';

type Timed = { tick: number; order: number; event: Record<string, unknown> };

function toTrack(items: Timed[], endTick: number): MidiEvent[] {
  items.sort((a, b) => a.tick - b.tick || a.order - b.order);
  let last = 0;
  const out: Record<string, unknown>[] = items.map(({ tick, event }) => {
    const e: Record<string, unknown> = { ...event, deltaTime: tick - last };
    last = tick;
    return e;
  });
  out.push({ type: 'endOfTrack', meta: true, deltaTime: Math.max(0, endTick - last) });
  return out as unknown as MidiEvent[];
}

const latin1 = (s: string) => String.fromCharCode(...new TextEncoder().encode(s));

/** 元の曲のテンポ・拍子・調・PPQ をそのまま引き継ぎ、渡したノートだけを 1 チャンネルに書く */
export function writeSong(
  song: Pick<Song, 'ppq' | 'tempos' | 'timeSigs' | 'keySigs'>, notes: Note[], trackName: string,
): Uint8Array {
  const meta: Timed[] = [
    ...song.timeSigs.map(({ tick, ...r }) => ({ tick, order: 0, event: { type: 'timeSignature', meta: true, ...r } })),
    ...song.keySigs.map(({ tick, ...r }) => ({ tick, order: 1, event: { type: 'keySignature', meta: true, ...r } })),
    ...song.tempos.map((t) => ({
      tick: t.tick, order: 2, event: { type: 'setTempo', meta: true, microsecondsPerBeat: t.usPerBeat },
    })),
  ];
  const body: Timed[] = [{ tick: 0, order: -1, event: { type: 'trackName', meta: true, text: latin1(trackName) } }];
  let end = 0;
  for (const n of notes) {
    end = Math.max(end, n.end);
    body.push({ tick: n.start, order: 1, event: { type: 'noteOn', channel: 0, noteNumber: n.midi, velocity: n.velocity } });
    // 同じ位置では、消す音を先に書く
    body.push({ tick: n.end, order: 0, event: { type: 'noteOff', channel: 0, noteNumber: n.midi, velocity: 0 } });
  }
  return new Uint8Array(writeMidi({
    header: { format: 1, numTracks: 2, ticksPerBeat: song.ppq },
    tracks: [toTrack(meta, end), toTrack(body, end)],
  }));
}
