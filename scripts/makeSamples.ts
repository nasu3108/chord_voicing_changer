import { mkdirSync, writeFileSync } from 'node:fs';
import { CHECK_FILES, CHECK_SONG } from '../src/core/checkMidi';
import { writeSong } from '../src/core/midi/write';
import { DEFAULT_STRUM_OUTPUT, STRUM_PRESETS, STRUM_TRACK_NAME, toStrumNotes } from '../src/core/strum';
import { makePlan } from '../src/core/engine';
import { newProject } from '../src/ui/state';
import { SAMPLES, sampleSong } from '../src/core/samples';

mkdirSync('samples', { recursive: true });
mkdirSync('check-midi', { recursive: true });
for (const s of SAMPLES) {
  const song = sampleSong(s);
  writeFileSync(`samples/${s.id}.mid`, writeSong(song, song.tracks[0].notes, s.title));
}
for (const f of CHECK_FILES) writeFileSync(`check-midi/${f.file}`, writeSong(CHECK_SONG, f.notes, f.title));

// ストラムの MIDI の確認用(Melody 用の音源で鳴らす)
const p = newProject(sampleSong(SAMPLES[0]));
const cutting = STRUM_PRESETS.find((x) => x.name.startsWith('16'))!;
const { notes, keys } = toStrumNotes({
  song: p.song, segments: p.segments, voicings: makePlan({ ...p, settings: p.voicing }).map((x) => x.voicing), config: p.voicing.config, profile: p.voicing.profile,
  patterns: [{ id: 'a', ...cutting }], ranges: [{ start: 0, end: p.segments.at(-1)!.end, patternId: 'a', anchor: 0 }], output: DEFAULT_STRUM_OUTPUT,
});
writeFileSync('check-midi/10_strum.mid', writeSong(p.song, [...keys, ...notes], STRUM_TRACK_NAME));
