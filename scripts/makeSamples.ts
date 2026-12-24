import { mkdirSync, writeFileSync } from 'node:fs';
import { CHECK_FILES, CHECK_SONG } from '../src/core/checkMidi';
import { writeSong } from '../src/core/midi/write';
import { SAMPLES, sampleSong } from '../src/core/samples';

mkdirSync('samples', { recursive: true });
mkdirSync('check-midi', { recursive: true });
for (const s of SAMPLES) {
  const song = sampleSong(s);
  writeFileSync(`samples/${s.id}.mid`, writeSong(song, song.tracks[0].notes, s.title));
}
for (const f of CHECK_FILES) writeFileSync(`check-midi/${f.file}`, writeSong(CHECK_SONG, f.notes, f.title));
