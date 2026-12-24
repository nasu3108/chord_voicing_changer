/** Karplus-Strong 法で、はじいた弦の音を作る。録音された音は使わない */
export function pluck(midi: number, sampleRate: number, brightness: number, seconds = 4): Float32Array {
  const freq = 440 * 2 ** ((midi - 69) / 12);
  const out = new Float32Array(Math.floor(sampleRate * seconds));
  // 平均化フィルタで半サンプル遅れるので、その分を引く。端数は 1 次の全域通過フィルタで補う
  const period = sampleRate / freq - 0.5;
  const n = Math.max(2, Math.floor(period - 0.1));
  const frac = period - n;
  const ap = (1 - frac) / (1 + frac);
  const line = new Float32Array(n);
  let seed = midi * 7919 + 1;
  let lp = 0;
  let sum = 0;
  for (let i = 0; i < n; i++) {
    seed = (seed * 1103515245 + 12345) % 2147483648;
    lp += ((seed / 1073741824 - 1) - lp) * brightness;
    line[i] = lp;
    sum += lp;
  }
  for (let i = 0; i < n; i++) line[i] -= sum / n;
  // 低い音ほど長く、高い音ほど早く減衰させる
  const decay = 0.001 ** (1 / (freq * (midi < 60 ? 5 : 3.5)));
  let prev = 0;
  let apIn = 0;
  let apOut = 0;
  let peak = 0;
  for (let i = 0, p = 0; i < out.length; i++) {
    const cur = line[p];
    out[i] = cur;
    peak = Math.max(peak, Math.abs(cur));
    const avg = (cur + prev) * 0.5 * decay;
    prev = cur;
    apOut = ap * avg + apIn - ap * apOut;
    apIn = avg;
    line[p] = apOut;
    p = p + 1 === n ? 0 : p + 1;
  }
  const fade = Math.floor(sampleRate * 0.05);
  for (let i = 0; i < out.length; i++) {
    out[i] /= peak || 1;
    if (i >= out.length - fade) out[i] *= (out.length - i) / fade;
  }
  return out;
}
