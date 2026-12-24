type Frets = (number | null)[];

export interface Fingering {
  fingers: number;
  /** 人差し指のセーハ。from、to は弦の位置(0 = 6 弦) */
  barre: { fret: number; from: number; to: number } | null;
  /** 開放弦を除いた最低・最高フレット。すべて開放弦なら 0 */
  min: number;
  max: number;
  /** 人差し指以外で、2 本以上の弦をまとめて押さえる箇所の数 */
  extraBarres: number;
}

/** 必要な指の数を数える。4 本の指とセーハで押さえられなければ null */
export function fingering(frets: Frets, maxFingers = 4): Fingering | null {
  const pressed = frets.flatMap((f, s) => (f !== null && f > 0 ? [{ f, s }] : []));
  if (!pressed.length) return { fingers: 0, barre: null, min: 0, max: 0, extraBarres: 0 };
  const min = Math.min(...pressed.map((p) => p.f));
  const max = Math.max(...pressed.map((p) => p.f));
  // 高いフレットは間隔が狭いので、1 フレット広く届く
  if (max - min > (min >= 7 ? 4 : 3)) return null;

  const last = frets.findLastIndex((f) => f !== null);
  /** 同じフレットの隣り合う弦を 1 本の指でまとめたときの、指の数 */
  const count = (fret: number, group: boolean): number => {
    const strings = pressed.filter((p) => p.f === fret).map((p) => p.s);
    if (!group) return strings.length;
    let n = 0;
    for (let i = 0; i < strings.length; i++) {
      let j = i;
      while (j + 1 < strings.length && strings[j + 1] === strings[j] + 1) j++;
      const next = frets[strings[j] + 1];
      // 寝かせた指が次の弦に触れるため、隣が開放弦のときと、3 本以上で隣も鳴らすときはまとめられない
      const ok = strings[j] === last || (next !== 0 && j - i === 1);
      n += ok ? 1 : j - i + 1;
      i = j;
    }
    return n;
  };
  const higher = [...new Set(pressed.filter((p) => p.f > min).map((p) => p.f))];
  const total = (group: boolean) => higher.reduce((s, f) => s + count(f, group), 0);
  /** まとめなくても指が足りるなら、1 本ずつ押さえる */
  const rest = (own: number) => {
    const [apart, grouped] = [total(false), total(true)];
    const group = own + apart > maxFingers;
    return { fingers: own + (group ? grouped : apart), extraBarres: group ? apart - grouped : 0 };
  };

  const low = pressed.filter((p) => p.f === min).map((p) => p.s);
  const from = low[0];
  const to = low.at(-1)!;
  const coversOpen = frets.slice(from, to + 1).includes(0) || (to < last && frets[to + 1] === 0 && low.length > 1);
  const options: Fingering[] = [];
  if (low.length > 1 && !coversOpen) {
    options.push({ ...rest(1), barre: { fret: min, from, to }, min, max });
  }
  options.push({ ...rest(low.length), barre: null, min, max });
  const ok = options.filter((o) => o.fingers <= maxFingers);
  // セーハなしでも 3 本以下の指で足りるなら、そちらを使う
  return ok.find((o) => !o.barre && o.fingers <= 3) ?? ok.sort((a, b) => a.fingers - b.fingers)[0] ?? null;
}
