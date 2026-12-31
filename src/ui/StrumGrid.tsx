import { useRef, useState, type KeyboardEvent, type PointerEvent, type RefObject } from 'react';
import { STEPS_PER_BAR, STRUM_SYMBOLS, isStroke, type StrumStep, type StrumSymbol } from '../core/strum';

export const SYMBOL_LABEL: Record<StrumSymbol, string> = { S: 'ストラム', M: 'ミュート', '=': 'のばす', '-': '無音' };
const DIR_LABEL = { down: 'ダウン', up: 'アップ' } as const;
const place = (i: number) => `${Math.floor(i / STEPS_PER_BAR) + 1}小節目 ${Math.floor((i % STEPS_PER_BAR) / 4) + 1}拍目の${(i % 4) + 1}`;

/** のばすマスを、元の音と同じ色にするための印 */
function tones(steps: StrumStep[]): StrumSymbol[] {
  let last: StrumSymbol = '-';
  return steps.map(({ symbol }) => { if (symbol !== '=') last = symbol; return last; });
}

interface Props {
  steps: StrumStep[];
  root: RefObject<HTMLDivElement | null>;
  onChange: (steps: StrumStep[]) => void;
  onPlace: (step: StrumStep) => void;
}

/** 記号の入力グリッド。押すと記号が変わり、右へなぞると音が伸びる。上の段がアクセント、下の段がダウンとアップ */
export function StrumGrid({ steps: saved, root, onChange, onPlace }: Props) {
  // なぞっている途中は、元に戻す履歴を増やさないように手元だけで変える
  const [draft, setDraft] = useState<StrumStep[] | null>(null);
  const drag = useRef<{ start: number; end: number } | null>(null);
  const steps = draft ?? saved;
  const tone = tones(steps);

  const cellAt = (x: number, y: number): number | null => {
    const cell = document.elementFromPoint(x, y)?.closest<HTMLElement>('[data-step]');
    return cell && root.current?.contains(cell) ? Number(cell.dataset.step) : null;
  };
  const put = (i: number, patch: Partial<StrumStep>) => {
    const next = { ...saved[i], ...patch };
    if (!isStroke(next.symbol)) next.accent = false;
    onChange(saved.map((s, k) => (k === i ? next : s)));
    if (isStroke(next.symbol)) onPlace(next);
  };
  const cycle = (i: number) => put(i, { symbol: STRUM_SYMBOLS[(STRUM_SYMBOLS.indexOf(saved[i].symbol) + 1) % STRUM_SYMBOLS.length] });
  const accent = (i: number) => { if (isStroke(saved[i].symbol)) put(i, { accent: !saved[i].accent }); };
  const turn = (i: number, dir = saved[i].dir === 'down' ? 'up' as const : 'down' as const) => { if (isStroke(saved[i].symbol)) put(i, { dir }); };

  const onPointerMove = (e: PointerEvent) => {
    const d = drag.current;
    const cell = d && cellAt(e.clientX, e.clientY);
    if (!d || cell === null) return;
    const end = Math.max(d.start, cell);
    if (end === d.end) return;
    d.end = end;
    setDraft(end === d.start ? null : saved.map((s, k) => {
      if (k > d.start && k <= end) return { ...s, symbol: '=', accent: false };
      // 音のないマスから引いたときは、ストラムを置いて伸ばす
      return k === d.start && !isStroke(s.symbol) ? { ...s, symbol: 'S' } : s;
    }));
  };
  const onPointerUp = (e: PointerEvent) => {
    const d = drag.current;
    drag.current = null;
    if (!d) return;
    if (draft) { onChange(draft); onPlace(draft[d.start]); setDraft(null); }
    else if (cellAt(e.clientX, e.clientY) === d.start) cycle(d.start);
  };
  const onKeyDown = (e: KeyboardEvent, i: number) => {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const focus = (k: number) => root.current?.querySelector<HTMLElement>(`[data-step="${Math.max(0, Math.min(steps.length - 1, k))}"]`)?.focus();
    const key = e.key.toUpperCase();
    if ((STRUM_SYMBOLS as string[]).includes(key)) { put(i, { symbol: key as StrumSymbol }); focus(i + 1); }
    else if (key === 'A' || key === '>') accent(i);
    else if (key === 'D') turn(i, 'down');
    else if (key === 'U') turn(i, 'up');
    else if (e.key === 'ArrowRight') focus(i + 1);
    else if (e.key === 'ArrowLeft') focus(i - 1);
    else if (e.key === 'Enter' || e.key === ' ') cycle(i);
    else return;
    e.preventDefault();
  };

  return (
    <div className="grid" ref={root} onPointerMove={onPointerMove} onPointerUp={onPointerUp} onPointerCancel={() => { drag.current = null; setDraft(null); }}>
      {Array.from({ length: steps.length / STEPS_PER_BAR }, (_, bar) => (
        <div className="grid-bar" key={bar} role="group" aria-label={`${bar + 1}小節目`}>
          <div className="grid-bar-name">{bar + 1}小節目</div>
          <div className="grid-cells">
            {steps.slice(bar * STEPS_PER_BAR, (bar + 1) * STEPS_PER_BAR).map((s, k) => {
              const i = bar * STEPS_PER_BAR + k;
              const stroke = isStroke(s.symbol);
              return (
                <div className="grid-column" key={i}>
                  <button type="button" className="accent" tabIndex={-1} disabled={!stroke} aria-pressed={s.accent} aria-label={`${place(i)}のアクセント`} onClick={() => accent(i)}>
                    {s.accent ? '>' : stroke ? '·' : ''}
                  </button>
                  <button
                    type="button" data-step={i} data-symbol={s.symbol} data-tone={tone[i]} className="cell"
                    aria-label={`${place(i)}: ${SYMBOL_LABEL[s.symbol]}${stroke ? `・${DIR_LABEL[s.dir]}` : ''}${s.accent ? '・アクセント' : ''}`}
                    onPointerDown={(e) => { if (e.button === 0) { drag.current = { start: i, end: i }; root.current?.setPointerCapture(e.pointerId); } }}
                    onKeyDown={(e) => onKeyDown(e, i)}
                    // 読み上げソフトなど、ポインターを使わない操作
                    onClick={(e) => { if (e.detail === 0) cycle(i); }}
                  >
                    <span className="cell-beat">{k % 4 === 0 ? k / 4 + 1 : ''}</span>
                    <span>{stroke ? s.symbol : ''}</span>
                  </button>
                  <button type="button" className={`dir ${s.dir}`} tabIndex={-1} disabled={!stroke} aria-label={`${place(i)}の向き: ${DIR_LABEL[s.dir]}`} title={stroke ? DIR_LABEL[s.dir] : undefined} onClick={() => turn(i)}>
                    {stroke ? (s.dir === 'down' ? '↓' : '↑') : ''}
                  </button>
                </div>
              );
            })}
          </div>
        </div>
      ))}
    </div>
  );
}
