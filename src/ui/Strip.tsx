import { useEffect, useMemo, useRef, useState, type RefObject } from 'react';
import { formatChord } from '../core/chord/qualities';
import type { PlanItem } from '../core/engine';
import { noteName, type Spelling } from '../core/noteName';
import { listBars } from '../core/timeline';
import { isBlank, type StyleRange } from '../core/types';
import { formatFrets } from '../core/voicing/basicShapes';
import { fingeringOf } from '../core/voicing/cost';
import type { Action, Project, State } from './state';

export const TECHNIQUE_LABEL = { chord: '通常', power: 'パワーコード', octave: 'オクターブ奏法' } as const;
export const GUITAR_LABEL = { electric: 'エレキ', acoustic: 'アコギ' } as const;
const BEAT = 28;
const MIN_WIDTH = 108;
const CHART = 62;

interface Props {
  project: Project;
  plan: Map<string, PlanItem>;
  selection: State['selection'];
  spelling: Spelling;
  rangeMode: boolean;
  setRangeMode: (on: boolean) => void;
  playhead: RefObject<HTMLDivElement | null>;
  /** tick → 横位置。再生位置の表示に使う */
  layout: RefObject<(tick: number) => number>;
  dispatch: (a: Action) => void;
}

export function rangeText(r: StyleRange): string {
  return [r.technique !== 'chord' && TECHNIQUE_LABEL[r.technique], r.guitar && `${GUITAR_LABEL[r.guitar]}の形`].filter(Boolean).join('・');
}

/** 帯 1 本ぶん。奏法とストラムで共通 */
type Row = 'style' | 'strum';
interface Band { start: number; end: number; text: string; className: string }

export function Strip({ project, plan, selection, spelling, rangeMode, setRangeMode, playhead, layout, dispatch }: Props) {
  const { segments, song, styleRanges, strumRanges, strums } = project;
  const box = useRef<HTMLDivElement>(null);
  const drag = useRef<{ anchor: number; moved: boolean } | null>(null);
  const tapped = useRef<number | null>(null);
  const [resizing, setResizing] = useState<{ row: Row; index: number; start: number; end: number } | null>(null);

  const { lefts, total } = useMemo(() => {
    const out: number[] = [];
    let x = 0;
    for (const s of segments) { out.push(x); x += Math.max(MIN_WIDTH, ((s.end - s.start) / song.ppq) * BEAT); }
    return { lefts: [...out, x], total: x };
  }, [segments, song.ppq]);

  const xOf = (tick: number): number => {
    if (!segments.length || tick <= segments[0].start) return 0;
    const i = segments.findLastIndex((s) => s.start <= tick);
    const s = segments[i];
    return lefts[i] + Math.min(1, (tick - s.start) / (s.end - s.start)) * (lefts[i + 1] - lefts[i]);
  };
  layout.current = xOf;

  const bars = useMemo(() => listBars(song, segments.at(-1)?.end ?? 0), [song, segments]);
  const barOf = (tick: number) => bars.findLastIndex((b) => b.start <= tick) + 1;

  useEffect(() => { if (!rangeMode) tapped.current = null; }, [rangeMode]);
  useEffect(() => {
    // 選んだコードが見える位置まで、横だけ動かす
    const el = box.current;
    if (!el) return;
    const [a, b] = [lefts[selection.from], lefts[selection.to + 1]];
    if (a < el.scrollLeft) el.scrollTo({ left: a - 20 });
    else if (b > el.scrollLeft + el.clientWidth) el.scrollTo({ left: Math.min(a - 20, b - el.clientWidth + 20) });
  }, [selection.from, selection.to, lefts]);

  const pick = (i: number, shift: boolean) => {
    if (shift) { dispatch({ type: 'select', from: selection.from, to: i }); return; }
    if (rangeMode) {
      if (tapped.current === null) { tapped.current = i; dispatch({ type: 'select', from: i }); return; }
      dispatch({ type: 'select', from: tapped.current, to: i });
      setRangeMode(false);
      return;
    }
    dispatch({ type: 'select', from: i });
  };

  // 音域の折れ線
  const top = segments.map((s) => (s.sourceNotes.length ? Math.max(...s.sourceNotes.map((n) => n.midi)) : null));
  const mine = segments.map((s) => plan.get(s.id)?.voicing?.notes.at(-1) ?? null);
  const all = [...top, ...mine].filter((n): n is number => n !== null);
  const lo = Math.min(...all, 60) - 1;
  const hi = Math.max(...all, 67) + 1;
  const y = (n: number) => 6 + ((hi - n) / (hi - lo)) * (CHART - 12);
  const path = (values: (number | null)[]) => values.map((v, i) => {
    if (v === null) return '';
    const joined = i > 0 && values[i - 1] !== null;
    return `${joined ? 'L' : 'M'}${lefts[i]} ${y(v)}H${lefts[i + 1]}`;
  }).join('');

  /** 帯の端を動かす。指やマウスの下にあるコードの境目に合わせる */
  const segmentAt = (clientX: number) => {
    const el = box.current!;
    const x = clientX - el.getBoundingClientRect().left + el.scrollLeft;
    return Math.max(0, Math.min(segments.length - 1, lefts.findLastIndex((l) => l <= x)));
  };
  const rows: Record<Row, Band[]> = {
    style: styleRanges.map((r) => ({ start: r.start, end: r.end, text: rangeText(r), className: r.technique })),
    strum: strumRanges.map((r) => ({ start: r.start, end: r.end, text: `ストラム: ${strums.find((x) => x.id === r.patternId)?.name ?? ''}`, className: 'strum' })),
  };
  const resized = (r: Band, side: 'start' | 'end', i: number) => (side === 'start'
    ? { start: Math.min(segments[i].start, r.end - 1), end: r.end }
    : { start: r.start, end: Math.max(segments[i].end, r.start + 1) });
  const commit = (row: Row, index: number, side: 'start' | 'end', i: number) => {
    const r = rows[row][index];
    const first = segments.findIndex((s) => s.end > r.start);
    const last = segments.findLastIndex((s) => s.start < r.end);
    const target = side === 'start' ? Math.min(i, last) : Math.max(i, first);
    if (target < 0 || target >= segments.length) return;
    const span = resized(r, side, target);
    if (span.start !== r.start || span.end !== r.end) dispatch({ type: row === 'style' ? 'resizeStyle' : 'resizeStrum', index, ...span });
  };
  const handle = (row: Row, index: number, side: 'start' | 'end') => {
    const r = rows[row][index];
    const at = side === 'start' ? segments.findIndex((s) => s.end > r.start) : segments.findLastIndex((s) => s.start < r.end);
    return (
      <button
        type="button" className={`handle ${side}`} aria-label={`${r.text}の範囲の${side === 'start' ? '始まり' : '終わり'}(左右キーで動かせます)`}
        onPointerDown={(e) => { e.currentTarget.setPointerCapture(e.pointerId); setResizing({ row, index, start: r.start, end: r.end }); }}
        onPointerMove={(e) => { if (resizing?.row === row && resizing.index === index) setResizing({ row, index, ...resized(r, side, segmentAt(e.clientX)) }); }}
        onPointerUp={(e) => { if (resizing) { setResizing(null); commit(row, index, side, segmentAt(e.clientX)); } }}
        onPointerCancel={() => setResizing(null)}
        onKeyDown={(e) => {
          const d = e.key === 'ArrowLeft' ? -1 : e.key === 'ArrowRight' ? 1 : 0;
          if (d) { e.preventDefault(); commit(row, index, side, at + d); }
        }}
      />
    );
  };
  const bands = (row: Row) => (
    <div className="bands">
      {rows[row].map((r, i) => {
        const shown = resizing?.row === row && resizing.index === i ? resizing : r;
        const left = xOf(shown.start);
        return (
          <div key={`${i}`} className={`band ${r.className}`} style={{ left, width: Math.max(24, xOf(shown.end) - left) }} title={r.text}>
            {handle(row, i, 'start')}
            <span className="band-label">{r.text}</span>
            <button type="button" className="band-clear" aria-label={`${r.text}の範囲を解除`} onClick={() => dispatch({ type: row === 'style' ? 'clearStyle' : 'clearStrum', index: i })}>×</button>
            {handle(row, i, 'end')}
          </div>
        );
      })}
    </div>
  );

  return (
    <div className="strip" ref={box}>
      <div className="strip-inner" style={{ width: total }}>
        {bands('style')}
        {strumRanges.length > 0 && bands('strum')}
        <div className="chips" role="group" aria-label="コードの一覧">
          {segments.map((s, i) => {
            const p = plan.get(s.id);
            const v = p?.voicing;
            const selected = i >= selection.from && i <= selection.to;
            const bar = barOf(s.start);
            const newBar = i === 0 || barOf(segments[i - 1].start) !== bar;
            const blank = isBlank(s);
            const warn = (!s.chosen && !blank) || (p && !v && !blank) || v?.dropped.length || v?.bassChanged;
            return (
              <button
                type="button" key={s.id} data-chip={i} aria-pressed={selected}
                className={`chip${selected ? ' selected' : ''}${newBar ? ' bar' : ''}${blank ? ' blank' : ''}`} style={{ width: lefts[i + 1] - lefts[i] }}
                onPointerDown={(e) => { if (e.pointerType === 'mouse' && e.button === 0) drag.current = { anchor: i, moved: false }; }}
                onPointerEnter={(e) => {
                  if (e.buttons === 1 && drag.current && drag.current.anchor !== i) {
                    drag.current.moved = true;
                    dispatch({ type: 'select', from: drag.current.anchor, to: i });
                  }
                }}
                onClick={(e) => {
                  const moved = drag.current?.moved;
                  drag.current = null;
                  if (!moved) pick(i, e.shiftKey);
                }}
                onKeyDown={(e) => {
                  const d = e.key === 'ArrowLeft' ? -1 : e.key === 'ArrowRight' ? 1 : 0;
                  if (!d || !segments[i + d]) return;
                  e.preventDefault();
                  pick(i + d, e.shiftKey);
                  box.current?.querySelector<HTMLElement>(`[data-chip="${i + d}"]`)?.focus();
                }}
              >
                <span className="chip-bar">{newBar ? `${bar} 小節` : ' '}</span>
                <span className="chip-name">{blank ? '空白' : formatChord(s.chosen, spelling)}</span>
                <span className="chip-frets">{v ? formatFrets(v.frets) : blank ? '鳴らさない' : '―'}</span>
                <span className="chip-flags">
                  {p?.pinned && <span title="押さえ方を固定">固定</span>}
                  {s.isNew && <span className="new" title="追加で読み込んだ MIDI で、新しく入ったか変わったコード">新</span>}
                  {s.edited && !s.blank && <span title="手で直した区間">直し</span>}
                  {!!warn && <span className="warn" title="確認が必要です">⚠</span>}
                </span>
              </button>
            );
          })}
        </div>
        <svg className="contour" width={total} height={CHART} role="img" aria-label="元の和音と、ギターの形の最高音の動き">
          {[lo + 1, hi - 1].map((n) => <line key={n} x1={0} x2={total} y1={y(n)} y2={y(n)} className="contour-grid" />)}
          <path d={path(mine)} className="line-guitar" />
          <path d={path(top)} className="line-source" />
          {segments.map((s, i) => (
            <rect key={s.id} x={lefts[i]} y={0} width={lefts[i + 1] - lefts[i]} height={CHART} className="contour-hit">
              <title>
                {`${formatChord(s.chosen, spelling)}\n元の最高音 ${top[i] === null ? '―' : noteName(top[i]!, spelling)}`
                  + `\nギターの最高音 ${mine[i] === null ? '―' : noteName(mine[i]!, spelling)}`
                  + (plan.get(s.id)?.voicing ? `\nポジション ${fingeringOf(plan.get(s.id)!.voicing!).min || '開放'}` : '')}
              </title>
            </rect>
          ))}
        </svg>
        <div className="playhead" ref={playhead} hidden />
      </div>
    </div>
  );
}
