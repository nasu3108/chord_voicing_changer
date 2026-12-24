import { mkdirSync, writeFileSync } from 'node:fs';
import { analyze } from '../src/core/chord/segment';
import { formatChord, parseChord } from '../src/core/chord/qualities';
import { DEFAULT_OUTPUT, toOutputNotes } from '../src/core/convert';
import { makePlan, type PlanInput } from '../src/core/engine';
import { writeSong } from '../src/core/midi/write';
import { noteName } from '../src/core/noteName';
import { SAMPLES, sampleSong } from '../src/core/samples';
import { DEFAULT_PROFILE, DEFAULT_VOICING_SETTINGS, type LowNotePolicy, type Voicing, type VoicingSettings } from '../src/core/types';
import { formatFrets } from '../src/core/voicing/basicShapes';

const settings = (guitar: 'electric' | 'acoustic', lowNotePolicy: LowNotePolicy): VoicingSettings =>
  ({ ...DEFAULT_VOICING_SETTINGS, guitar, profile: { ...DEFAULT_PROFILE, lowNotePolicy } });
const show = (v: Voicing) => `\`${formatFrets(v.frets)}\`${v.origin === 'computed' ? '\\*' : ''}`;
const run = (segments: PlanInput['segments'], s: VoicingSettings) => makePlan({ segments, styleRanges: [], pins: {}, settings: s });

let md = `# 計算で作った押さえ方の一覧

\`npm run docs\` で作り直せる。\`*\` は計算で作った形、印のないものは基本の形。元の和音の最高音は 65 として計算した。

- **範囲 48 以上**: 今の初期設定。キースイッチと重なる低い音を使わず、ルート(分数コードはベース音)を最低音に保つ。
- **1 オクターブ上げる**: 出力を +12 する設定。ギターの低い音がすべて使えるので、本来のギターらしい形が並ぶ。

`;
for (const [title, policy] of [['範囲 48 以上(初期設定)', 'keepRoot'], ['1 オクターブ上げる', 'octaveUp']] as const) {
  md += `## ${title}\n\n| コード | エレキ | アコギ |\n| :- | :- | :- |\n`;
  for (const name of ['C6', 'Am6', 'G/B', 'D/F#', 'C/E', 'C/G', 'F/G', 'C/D', 'Am7/G', 'G13', 'C13', 'E7#9', 'Dm9', 'Fmaj9', 'Gsus4', 'Bm7b5', 'Cdim7', 'Caug', 'Asus2']) {
    const cell = (g: 'electric' | 'acoustic') => run([{
      id: 'a', start: 0, chosen: parseChord(name), sourceNotes: [{ midi: 65, start: 0, end: 1, velocity: 80 }],
    }], settings(g, policy))[0].choices.slice(0, 4).map(show).join('、');
    md += `| ${name} | ${cell('electric')} | ${cell('acoustic')} |\n`;
  }
  md += '\n';
}
md += '## サンプル進行のおすすめ(エレキとアコギの比較)\n\n';
mkdirSync('check-midi/converted', { recursive: true });
for (const s of SAMPLES) {
  const song = sampleSong(s);
  const segments = analyze(song, [song.tracks[0].id]);
  md += `### ${s.title}\n\n| 設定 | ${segments.map((x) => formatChord(x.chosen)).join(' | ')} |\n|${' :- |'.repeat(segments.length + 1)}\n`;
  md += `| 元の最高音 | ${segments.map((x) => noteName(Math.max(...x.sourceNotes.map((n) => n.midi)))).join(' | ')} |\n`;
  for (const [label, policy] of [['48 以上', 'keepRoot'], ['+12', 'octaveUp']] as const) for (const g of ['electric', 'acoustic'] as const) {
    const plan = run(segments, settings(g, policy));
    md += `| ${g === 'electric' ? 'エレキ' : 'アコギ'}・${label} | ${plan.map((p) => show(p.voicing!)).join(' | ')} |\n`;
    if (g === 'electric' && s.id !== 'slash') {
      for (const [suffix, lead] of [['on-beat', 0], ['early', 40]] as const) {
        const notes = toOutputNotes(song, segments, plan.map((p) => p.voicing), settings(g, policy).profile, { ...DEFAULT_OUTPUT, lead });
        writeFileSync(`check-midi/converted/${s.id}_${policy === 'keepRoot' ? 'normal' : 'plus12'}_${suffix}.mid`, writeSong(song, notes, `${s.title}`));
      }
    }
  }
  md += '\n';
}
writeFileSync('docs/computed-voicings.md', md);
