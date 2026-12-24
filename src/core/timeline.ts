import type { Song } from './types';

export interface Bar { index: number; start: number; end: number; numerator: number; denominator: number }

type Meter = Pick<Song, 'ppq' | 'timeSigs'>;

/** untilTick を含む小節までの一覧。小節の途中で拍子が変わったら、そこから新しい小節にする */
export function listBars(song: Meter, untilTick: number): Bar[] {
  const sigs = song.timeSigs.length && song.timeSigs[0].tick === 0
    ? song.timeSigs
    : [{ tick: 0, numerator: 4, denominator: 4 }, ...song.timeSigs];
  const bars: Bar[] = [];
  let tick = 0;
  let si = 0;
  while (tick < untilTick || bars.length === 0) {
    while (si + 1 < sigs.length && sigs[si + 1].tick <= tick) si++;
    const { numerator, denominator } = sigs[si];
    let end = tick + Math.max(1, Math.round((song.ppq * 4 * numerator) / denominator));
    if (si + 1 < sigs.length && sigs[si + 1].tick < end) end = sigs[si + 1].tick;
    bars.push({ index: bars.length, start: tick, end, numerator, denominator });
    tick = end;
  }
  return bars;
}

/** その位置で鳴り終わる音が属する小節の終わり */
export function barEndAt(song: Meter, tick: number): number {
  return listBars(song, tick).at(-1)!.end;
}

export function ticksToSeconds(song: Pick<Song, 'ppq' | 'tempos'>, tick: number): number {
  let sec = 0;
  let last = 0;
  let us = 500000;
  for (const t of song.tempos) {
    if (t.tick >= tick) break;
    sec += ((t.tick - last) / song.ppq) * (us / 1e6);
    last = t.tick;
    us = t.usPerBeat;
  }
  return sec + ((tick - last) / song.ppq) * (us / 1e6);
}

export function secondsToTicks(song: Pick<Song, 'ppq' | 'tempos'>, seconds: number): number {
  let sec = 0;
  let last = 0;
  let us = 500000;
  for (const t of song.tempos) {
    const next = sec + ((t.tick - last) / song.ppq) * (us / 1e6);
    if (next >= seconds) break;
    sec = next;
    last = t.tick;
    us = t.usPerBeat;
  }
  return last + ((seconds - sec) / (us / 1e6)) * song.ppq;
}
