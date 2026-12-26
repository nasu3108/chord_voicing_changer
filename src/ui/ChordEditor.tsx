import { useEffect, useState } from 'react';
import { QUALITIES, bassPc, formatChord, getQuality, parseChord, sameChord } from '../core/chord/qualities';
import { pcName, type Spelling } from '../core/noteName';
import type { ChordName, Segment } from '../core/types';
import { pc } from '../core/types';

/** ボタンの並び。登録したコードの種類は、どれかの組に必ず入れる(テストで確認) */
export const QUALITY_GROUPS: [string, string[]][] = [
  ['基本', ['maj', 'm', '5', 'sus4', 'sus2', 'dim', 'aug']],
  ['6th・7th', ['7', 'm7', 'maj7', 'mMaj7', '6', 'm6', '7sus4', 'm7b5', 'dim7', '7#5']],
  ['テンション', ['add9', 'madd9', '9', 'm9', 'maj9', '69', '9sus4', '7b9', '7#9', 'm11', '13']],
];
const ALL_PCS = Array.from({ length: 12 }, (_, i) => i);

function withBass(root: number, quality: string, bass: number): ChordName {
  return bass === root ? { root, quality } : { root, quality, bass };
}

/** コードそのものを選び直す。押すたびに反映する */
export function ChordEditor({ seg, spelling, onChange }: { seg: Segment; spelling: Spelling; onChange: (c: ChordName | null) => void }) {
  const { chosen } = seg;
  const [text, setText] = useState('');
  const [error, setError] = useState(false);
  useEffect(() => { setText(chosen ? formatChord(chosen, spelling) : ''); setError(false); }, [seg.id, chosen, spelling]);
  const change = (c: ChordName | null) => { if (!sameChord(c, chosen)) onChange(c); };
  const submit = () => {
    if (!text.trim()) { change(null); return; }
    const chord = parseChord(text);
    setError(!chord);
    if (chord) change(chord);
  };
  // 「不明」のときは、最も低い音をルートと仮定して選び始める
  const base = chosen ?? { root: pc(Math.min(...seg.sourceNotes.map((n) => n.midi))) || 0, quality: 'maj' };
  return (
    <div className="chord-editor" role="group" aria-label="コードを変える">
      <div className="pick" role="group" aria-label="ルート">
        <span>ルート</span>
        <span className="pick-buttons">
          {ALL_PCS.map((p) => <button type="button" key={p} aria-pressed={chosen?.root === p} onClick={() => change({ root: p, quality: base.quality })}>{pcName(p, spelling)}</button>)}
        </span>
      </div>
      {QUALITY_GROUPS.map(([title, ids]) => (
        <div className="pick" role="group" aria-label={title} key={title}>
          <span>{title}</span>
          <span className="pick-buttons">
            {ids.map((id) => <button type="button" key={id} aria-pressed={chosen?.quality === id} onClick={() => change(withBass(base.root, id, bassPc(base)))}>{getQuality(id).symbol || 'メジャー'}</button>)}
          </span>
        </div>
      ))}
      <div className="pick-row">
        <label>ベース音
          <select value={bassPc(base)} disabled={!chosen} onChange={(e) => change(withBass(base.root, base.quality, Number(e.target.value)))}>
            {ALL_PCS.map((i) => pc(base.root + i)).map((p) => <option key={p} value={p}>{p === base.root ? 'ルートと同じ' : `${pcName(p, spelling)}(${formatChord(withBass(base.root, base.quality, p), spelling)})`}</option>)}
          </select>
        </label>
        <form onSubmit={(e) => { e.preventDefault(); submit(); }}>
          <label>コード名
            <input value={text} onChange={(e) => setText(e.target.value)} list="qualities" autoCapitalize="off" autoCorrect="off" spellCheck={false} placeholder="例: F#m7b5、G/B" aria-invalid={error} />
          </label>
          <button type="submit">変更</button>
        </form>
        <datalist id="qualities">{QUALITIES.map((q) => <option key={q.id} value={`${pcName(base.root, spelling)}${q.symbol}`} />)}</datalist>
      </div>
      {error && <p className="error" role="alert">読み取れないコード名です。「Am7」「F#m7b5」「G/B」のように書いてください。</p>}
      {seg.candidates.length > 0 && (
        <div className="guesses">
          <span>元の MIDI から読み取った候補</span>
          {seg.candidates.map((c) => <button type="button" key={formatChord(c)} aria-pressed={sameChord(c, chosen)} onClick={() => change(c)}>{formatChord(c, spelling)}</button>)}
        </div>
      )}
      <p className="muted small">押すとすぐに変わり、新しいコードを鳴らします。戻すときは、画面の上の「元に戻す」を押してください。</p>
    </div>
  );
}
