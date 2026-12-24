import type { Voicing } from '../core/types';
import { fingeringOf } from '../core/voicing/cost';
import { formatFrets } from '../core/voicing/basicShapes';

const W = 92;
const X0 = 16;
const Y0 = 20;
const GX = 13;
const GY = 17;

/** 指板図。左が 6 弦(低い弦)、右が 1 弦 */
export function Diagram({ voicing, openNotes }: { voicing: Voicing; openNotes: number[] }) {
  const f = fingeringOf(voicing);
  const rows = Math.max(4, f.max - f.min + 1, f.max <= 4 ? f.max : 0);
  const base = f.max <= 4 ? 1 : f.min;
  const x = (s: number) => X0 + s * GX;
  const y = (fret: number) => Y0 + (fret - base + 0.5) * GY;
  const strings = voicing.frets.length;
  // 同じ高さの音を 2 つの弦で鳴らすこともあるので、省いた音は低い弦から順に対応させる
  const dropped = [...voicing.dropped];
  const off = voicing.frets.map((fret, s) => {
    const i = fret === null ? -1 : dropped.indexOf(openNotes[s] + fret);
    if (i >= 0) dropped.splice(i, 1);
    return i >= 0;
  });
  return (
    <svg className="diagram" viewBox={`0 0 ${W} ${Y0 + rows * GY + 6}`} role="img" aria-label={`押さえ方 ${formatFrets(voicing.frets)}`}>
      {Array.from({ length: rows + 1 }, (_, i) => (
        <line key={i} x1={x(0)} x2={x(strings - 1)} y1={Y0 + i * GY} y2={Y0 + i * GY} className={i === 0 && base === 1 ? 'nut' : 'grid'} />
      ))}
      {Array.from({ length: strings }, (_, s) => <line key={s} x1={x(s)} x2={x(s)} y1={Y0} y2={Y0 + rows * GY} className="grid" />)}
      {base > 1 && <text x={X0 - 6} y={Y0 + GY * 0.5 + 3.5} className="fretno" textAnchor="end">{base}</text>}
      {f.barre && <line x1={x(f.barre.from)} x2={x(f.barre.to)} y1={y(f.barre.fret)} y2={y(f.barre.fret)} className="barre" />}
      {voicing.frets.map((fret, s) => {
        if (fret === null) return <text key={s} x={x(s)} y={Y0 - 6} textAnchor="middle" className="mark">×</text>;
        if (off[s]) {
          return (
            <g key={s}>
              {fret > 0 && <circle cx={x(s)} cy={y(fret)} r={4.6} className="dot off" />}
              <text x={x(s)} y={Y0 - 6} textAnchor="middle" className="mark">省</text>
            </g>
          );
        }
        return fret === 0
          ? <circle key={s} cx={x(s)} cy={Y0 - 9.5} r={3.4} className="open" />
          : <circle key={s} cx={x(s)} cy={y(fret)} r={5} className="dot" />;
      })}
    </svg>
  );
}
