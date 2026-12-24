import { describe, expect, it } from 'vitest';
import { analyze } from '../src/core/chord/segment';
import type { OutputSettings } from '../src/core/convert';
import { SAMPLES, sampleSong } from '../src/core/samples';
import { DEFAULT_VOICING_SETTINGS } from '../src/core/types';
import { POLICIES, TECHNIQUES, check, convert, settingsFor } from './helpers';

describe('書き出したファイルを読み戻して確認', () => {
  it('全サンプル × ギター × 低音の扱い × 奏法', () => {
    for (const s of SAMPLES) for (const guitar of ['electric', 'acoustic'] as const) for (const policy of POLICIES) for (const technique of TECHNIQUES) {
      const song = sampleSong(s);
      const segments = analyze(song, ['1:0']);
      const settings = settingsFor(guitar, policy);
      const { plan, back } = convert(song, segments, settings, [{ start: 0, end: song.endTick, technique }]);
      check(segments, plan, back, settings);
      expect(plan.every((p) => p.voicing)).toBe(true);
    }
  });
});

describe('長さと位置', () => {
  const song = sampleSong(SAMPLES[0]);
  const segments = analyze(song, ['1:0']);
  const spans = (o: Partial<OutputSettings>, list = segments) => {
    const groups = Map.groupBy(convert(song, list, DEFAULT_VOICING_SETTINGS, [], o).back, (n) => n.start);
    return [...groups.values()].map((g) => [g[0].start, g[0].end]);
  };
  it('次のコードの直前まで伸ばし、最後は小節の終わりまで', () => {
    const s = spans({});
    expect(s[0]).toEqual([0, 1910]);
    expect(s.at(-1)).toEqual([7 * 1920, 8 * 1920]);
  });
  it('拍より前に出す設定では、曲の頭より前に出ない', () => {
    expect(spans({ lead: 30 }).slice(0, 2)).toEqual([[0, 1880], [1890, 3800]]);
  });
  it('開始位置をそろえる', () => {
    const late = segments.map((s, i) => ({ ...s, start: s.start + (i ? 25 : 0) }));
    expect(spans({ align: 0.5 }, late).map((x) => x[0])).toEqual(segments.map((s) => s.start));
  });
  it('休みを残す設定では、元の終わりで止める', () => {
    expect(spans({ keepRests: true })[0][1]).toBe(segments[0].sourceEnd - 0 > 1910 ? 1910 : segments[0].sourceEnd);
  });
  it('短い区間が続いても、順番が入れ替わらず、重ならない', () => {
    const tight = segments.map((s, i) => ({ ...s, start: i * 3, end: i * 3 + 3 }));
    const s = spans({ align: 1, lead: 100, gap: 50 }, tight);
    expect(s).toHaveLength(tight.length);
    for (let i = 1; i < s.length; i++) expect(s[i][0]).toBeGreaterThanOrEqual(s[i - 1][1]);
  });
  it('強さは元の平均。上限で抑え、固定の値にもできる', () => {
    const v = (o: Partial<OutputSettings>) => convert(song, segments, DEFAULT_VOICING_SETTINGS, [], o).back[0].velocity;
    expect([v({}), v({ velocity: 64 }), v({ velocity: 127 })]).toEqual([84, 64, 110]);
  });
});
