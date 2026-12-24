import { useEffect, useState } from 'react';
import { QUALITIES, bassPc, formatChord, parseChord, sameChord } from '../core/chord/qualities';
import type { PlanItem } from '../core/engine';
import { noteName, pcName, type Spelling } from '../core/noteName';
import type { Segment, Voicing } from '../core/types';
import { formatFrets } from '../core/voicing/basicShapes';
import { fingeringOf, moveCost } from '../core/voicing/cost';
import { placeLabel } from '../core/voicing/pick';
import { Diagram } from './Diagram';
import type { Action, Project } from './state';

interface Props {
  project: Project;
  index: number;
  plan: Map<string, PlanItem>;
  spelling: Spelling;
  dispatch: (a: Action) => void;
  audition: (notes: number[]) => void;
}

function reason(v: Voicing, before: Voicing | null): string {
  const f = fingeringOf(v);
  const parts = [f.fingers ? `指 ${f.fingers} 本` : '指を使わない'];
  if (f.barre) parts.push('セーハあり');
  if (before) {
    const d = Math.abs(f.min - fingeringOf(before).min);
    parts.push(moveCost(before, v) < 0.3 ? '前の形とほぼ同じ' : d && f.min && fingeringOf(before).min ? `前から ${d} フレット移動` : '前と近い位置');
  }
  return parts.join('・');
}

function Card({ v, item, before, spelling, project, onPick, onPlay }: {
  v: Voicing; item: PlanItem; before: Voicing | null; spelling: Spelling; project: Project; onPick: () => void; onPlay: () => void;
}) {
  const text = formatFrets(v.frets);
  const used = !!item.voicing && formatFrets(item.voicing.frets) === text;
  return (
    <div className={`card${used ? ' used' : ''}`}>
      <button type="button" className="card-main" aria-pressed={used} onClick={onPick} aria-label={`${text} を使う`}>
        <span className="card-tags">
          {used && <b className="tag use">{item.pinned ? '✓ 固定中' : '✓ おすすめ'}</b>}
          {v.origin === 'computed' && <span className="tag">計算で作った形</span>}
          {!used && v.origin !== 'computed' && <span className="tag ghost">{v.origin === 'basic' ? '基本の形' : ' '}</span>}
        </span>
        <Diagram voicing={v} openNotes={project.voicing.config.openNotes} />
        <span className="card-frets">{text}</span>
        <span className="card-place">{placeLabel(v)}</span>
        <span className="card-notes">{v.notes.map((n) => noteName(n, spelling)).join(' ')}</span>
        <span className="card-reason">{reason(v, before)}</span>
        {v.omitted.length > 0 && <span className="card-note">省いた音: {v.omitted.map((p) => pcName(p, spelling)).join('、')}</span>}
        {v.dropped.length > 0 && <span className="card-note warn">⚠ 範囲外で鳴らさない: {v.dropped.map((n) => noteName(n, spelling)).join('、')}</span>}
        {v.bassChanged && <span className="card-note warn">⚠ 最低音が {pcName(v.notes[0], spelling)} に変わる</span>}
      </button>
      <button type="button" className="card-play" onClick={onPlay} aria-label={`${text} を鳴らす`}>▶ 鳴らす</button>
    </div>
  );
}

function ChordEditor({ seg, spelling, dispatch }: { seg: Segment; spelling: Spelling; dispatch: (a: Action) => void }) {
  const [text, setText] = useState(formatChord(seg.chosen, spelling));
  const [error, setError] = useState(false);
  useEffect(() => { setText(seg.chosen ? formatChord(seg.chosen, spelling) : ''); setError(false); }, [seg.id, seg.chosen, spelling]);
  const submit = () => {
    if (!text.trim()) { if (seg.chosen) dispatch({ type: 'rename', id: seg.id, chord: null }); return; }
    const chord = parseChord(text);
    setError(!chord);
    if (chord && !sameChord(chord, seg.chosen)) dispatch({ type: 'rename', id: seg.id, chord });
  };
  return (
    <div className="editor">
      <form onSubmit={(e) => { e.preventDefault(); submit(); }}>
        <label>コード名
          <input value={text} onChange={(e) => setText(e.target.value)} list="qualities" autoCapitalize="off" autoCorrect="off" spellCheck={false} placeholder="例: F#m7b5、G/B" aria-invalid={error} />
        </label>
        <button type="submit">変更</button>
      </form>
      <datalist id="qualities">{QUALITIES.map((q) => <option key={q.id} value={`${pcName(seg.chosen?.root ?? 0, spelling)}${q.symbol}`} />)}</datalist>
      {error && <p className="error" role="alert">読み取れないコード名です。「Am7」「F#m7b5」「G/B」のように書いてください。</p>}
      {seg.candidates.length > 0 && (
        <div className="guesses">
          <span>解析の候補:</span>
          {seg.candidates.map((c) => (
            <button type="button" key={formatChord(c)} aria-pressed={sameChord(c, seg.chosen)} onClick={() => { if (!sameChord(c, seg.chosen)) dispatch({ type: 'rename', id: seg.id, chord: c }); }}>
              {formatChord(c, spelling)}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

function SegmentTools({ project, index, dispatch }: { project: Project; index: number; dispatch: (a: Action) => void }) {
  const seg = project.segments[index];
  const { ppq } = project.song;
  const beats = Array.from({ length: Math.ceil((seg.end - seg.start) / ppq) - 1 }, (_, i) => i + 1);
  const [beat, setBeat] = useState(1);
  const at = Math.min(beat, Math.max(1, beats.length));
  return (
    <div className="segment-tools">
      <span className="tool">
        <label>分ける位置
          <select value={at} disabled={!beats.length} onChange={(e) => setBeat(Number(e.target.value))}>
            {beats.length ? beats.map((b) => <option key={b} value={b}>頭から {b} 拍</option>) : <option value={1}>1 拍以下</option>}
          </select>
        </label>
        <button type="button" disabled={!beats.length} onClick={() => dispatch({ type: 'split', id: seg.id, at: seg.start + at * ppq })}>2 つに分ける</button>
      </span>
      <button type="button" disabled={index + 1 >= project.segments.length} onClick={() => dispatch({ type: 'merge', id: seg.id })}>次のコードとつなげる</button>
      <span className="tool">
        <span>始まりを 1/4 拍</span>
        <button type="button" onClick={() => dispatch({ type: 'moveStart', id: seg.id, start: seg.start - ppq / 4 })}>← 前へ</button>
        <button type="button" onClick={() => dispatch({ type: 'moveStart', id: seg.id, start: seg.start + ppq / 4 })}>後ろへ →</button>
      </span>
    </div>
  );
}

export function Detail({ project, index, plan, spelling, dispatch, audition }: Props) {
  const [more, setMore] = useState(false);
  const seg = project.segments[index];
  if (!seg) return null;
  const item = plan.get(seg.id);
  const prev = index > 0 ? plan.get(project.segments[index - 1].id)?.voicing ?? null : null;
  const cards = (list: Voicing[]) => list.map((v) => (
    <Card
      key={formatFrets(v.frets)} v={v} item={item!} before={prev} spelling={spelling} project={project}
      onPlay={() => audition(v.notes)}
      onPick={() => {
        audition(v.notes);
        dispatch({ type: 'pin', id: seg.id, pin: { frets: formatFrets(v.frets), technique: item!.technique } });
      }}
    />
  ));
  return (
    <section className="panel detail" aria-label="選んだコード">
      <div className="detail-head">
        <h2>{formatChord(seg.chosen, spelling)}</h2>
        <p className="muted">
          元の音: {[...new Set(seg.sourceNotes.map((n) => n.midi))].sort((a, b) => a - b).map((n) => noteName(n, spelling)).join(' ')}
          <button type="button" className="link" onClick={() => audition([...new Set(seg.sourceNotes.map((n) => n.midi))])}>▶ 鳴らす</button>
        </p>
        {item?.pinned && <button type="button" onClick={() => dispatch({ type: 'pin', id: seg.id, pin: null })}>固定を外しておすすめに戻す</button>}
      </div>
      {!seg.chosen && <p className="callout">⚠ コード名を判断できませんでした。下の「コード名と区間を直す」で選ぶと、押さえ方が出ます。このままでは、この区間は無音になります。</p>}
      {item?.pinLost && <p className="callout">⚠ 固定した形は今の設定では使えないため、おすすめの形を使っています。</p>}
      {item?.bassIgnored && item.voicing && seg.chosen && <p className="callout">この奏法ではルートの音を弾くため、分数コードのベース音 {pcName(bassPc(seg.chosen), spelling)} は使いません。</p>}
      {seg.chosen && item && !item.voicing && <p className="callout">⚠ 今の設定では、このコードを押さえられる形がありません。音の数の上限や、低い音の扱いを変えてください。</p>}
      {seg.chosen && item && item.choices.length > 0 && (
        <>
          <p className="muted small">形を選ぶとそのコードに固定し、残りのおすすめを合わせて計算し直します。</p>
          <div className="cards">{cards(item.choices)}</div>
          {item.others.length > 0 && (
            <>
              <button type="button" className="link" aria-expanded={more} onClick={() => setMore(!more)}>
                {more ? '▾' : '▸'} ほかの形も見る({item.guitar === 'electric' ? 'アコギ' : 'エレキ'}向き)
              </button>
              {more && <div className="cards">{cards(item.others)}</div>}
            </>
          )}
        </>
      )}
      <details className="fix" open={!seg.chosen || undefined}>
        <summary>コード名と区間を直す</summary>
        <ChordEditor seg={seg} spelling={spelling} dispatch={dispatch} />
        <SegmentTools project={project} index={index} dispatch={dispatch} />
      </details>
    </section>
  );
}
