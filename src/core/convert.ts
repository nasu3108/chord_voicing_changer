import type { Note, OutputProfile, Segment, Song, Voicing } from './types';
import { barEndAt } from './timeline';
import { isPlayable, outputShift } from './voicing/range';

export interface OutputSettings {
  /** 次のコードとの間に空ける長さ(480 分解能での tick) */
  gap: number;
  /** 拍より前に出す長さ(480 分解能での tick) */
  lead: number;
  /** 開始位置をそろえる間隔(拍)。0 はそろえない */
  align: number;
  velocity: 'source' | number;
  /** アルペジオのスライドが付かないように、強さを抑える上限 */
  velocityCap: number;
  keepRests: boolean;
}
export const DEFAULT_OUTPUT: OutputSettings = {
  gap: 10, lead: 0, align: 0, velocity: 'source', velocityCap: 110, keepRests: false,
};

/** 区間と押さえ方から、書き出すノートを作る。voicings は区間と同じ順 */
export function toOutputNotes(
  song: Pick<Song, 'ppq' | 'timeSigs'>, segments: Segment[], voicings: (Voicing | null)[],
  profile: OutputProfile, o: OutputSettings,
): Note[] {
  const scale = song.ppq / 480;
  const gap = Math.max(1, Math.round(o.gap * scale));
  const lead = Math.round(o.lead * scale);
  const grid = o.align > 0 ? song.ppq * o.align : 0;
  const shift = outputShift(profile);

  let previous = -1;
  const starts = segments.map((s) => {
    const aligned = grid ? Math.round(s.start / grid) * grid : s.start;
    // そろえたり前に出したりしても、順番が入れ替わらないようにする
    previous = Math.max(previous + 1, Math.max(0, Math.round(aligned) - lead));
    return previous;
  });
  return segments.flatMap((s, i) => {
    const v = voicings[i];
    if (!v) return [];
    const isLast = i === segments.length - 1;
    let end = isLast ? Math.max(barEndAt(song, s.sourceEnd), starts[i] + 1) : starts[i + 1] - gap;
    if (o.keepRests) end = Math.min(end, s.sourceEnd - (isLast ? 0 : lead));
    // 区間がすき間より短いときも、次のコードには重ねない
    if (end <= starts[i]) end = isLast ? starts[i] + 1 : Math.min(starts[i] + 1, starts[i + 1]);
    const average = s.sourceNotes.reduce((a, n) => a + n.velocity, 0) / Math.max(1, s.sourceNotes.length) || 80;
    const velocity = Math.max(1, Math.min(127, o.velocityCap, Math.round(o.velocity === 'source' ? average : o.velocity)));
    return v.notes.filter((n) => isPlayable(n, profile)).map((n) => ({ midi: n + shift, start: starts[i], end, velocity }));
  });
}
