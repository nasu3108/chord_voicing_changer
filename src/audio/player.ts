import type { Note, Song } from '../core/types';
import { secondsToTicks, ticksToSeconds } from '../core/timeline';
import { pluck } from './string';

export type Side = 'source' | 'guitar' | 'strum';
const SIDES: Side[] = ['source', 'guitar', 'strum'];
export interface PlayRequest {
  song: Pick<Song, 'ppq' | 'tempos'>;
  source: Note[];
  guitar: Note[];
  /** ストラム。弦ごとのずれは、すでに付いている */
  strum: (Note & { muted: boolean })[];
  from: number;
  to: number;
  /** 1 が元の速さ */
  speed: number;
}
interface Event { at: number; until: number; midi: number; gain: number; side: Side; muted?: boolean }

const AHEAD = 0.25;

export class Player {
  private ctx: AudioContext | null = null;
  private buses: Record<Side, GainNode> | null = null;
  private buffers = new Map<string, AudioBuffer>();
  private voices = new Set<AudioBufferSourceNode>();
  private timer = 0;
  private events: Event[] = [];
  private next = 0;
  private startedAt = 0;
  private request: PlayRequest | null = null;
  private side: Side = 'guitar';
  onEnd: () => void = () => {};

  private init(): AudioContext {
    if (!this.ctx) {
      const ctx = new AudioContext();
      const master = ctx.createDynamicsCompressor();
      const volume = ctx.createGain();
      volume.gain.value = 0.7;
      master.connect(volume).connect(ctx.destination);
      const bus = () => { const g = ctx.createGain(); g.connect(master); return g; };
      this.buses = { source: bus(), guitar: bus(), strum: bus() };
      this.ctx = ctx;
      this.setSide(this.side);
    }
    void this.ctx.resume();
    return this.ctx;
  }

  /** 止めずに、聴く側だけを切り替える */
  setSide(side: Side) {
    this.side = side;
    if (!this.buses || !this.ctx) return;
    for (const s of SIDES) {
      this.buses[s].gain.setTargetAtTime(s === side ? 1 : 0, this.ctx.currentTime, 0.015);
    }
  }

  get playing() { return this.request !== null; }

  /** 今の再生位置(tick)。止まっているときは null */
  position(): number | null {
    if (!this.request || !this.ctx) return null;
    const r = this.request;
    const sec = ticksToSeconds(r.song, r.from) + Math.max(0, this.ctx.currentTime - this.startedAt) * r.speed;
    return Math.min(r.to, secondsToTicks(r.song, sec));
  }

  play(r: PlayRequest) {
    this.halt();
    const ctx = this.init();
    const base = ticksToSeconds(r.song, r.from);
    const time = (tick: number) => (ticksToSeconds(r.song, tick) - base) / r.speed;
    const collect = (notes: (Note & { muted?: boolean })[], side: Side): Event[] => {
      const starts = new Map<number, number>();
      return notes.filter((n) => n.end > r.from && n.start < r.to).map((n) => {
        // ギターは低い弦から順に、わずかにずらして鳴らす
        const order = starts.get(n.start) ?? 0;
        starts.set(n.start, order + 1);
        return {
          side, midi: n.midi, muted: n.muted, gain: (0.25 + (n.velocity / 127) * 0.5) * 0.45,
          at: time(Math.max(n.start, r.from)) + (side === 'guitar' ? order * 0.014 : 0), until: time(Math.min(n.end, r.to)),
        };
      });
    };
    this.events = [...collect(r.source, 'source'), ...collect(r.guitar, 'guitar'), ...collect(r.strum, 'strum')].sort((a, b) => a.at - b.at);
    this.next = 0;
    this.request = r;
    this.startedAt = ctx.currentTime + 0.06;
    const length = time(r.to);
    const tick = () => {
      const now = ctx.currentTime - this.startedAt;
      while (this.next < this.events.length && this.events[this.next].at < now + AHEAD) this.sound(this.events[this.next++], this.startedAt);
      if (now >= length) { this.stop(); this.onEnd(); }
    };
    tick();
    this.timer = window.setInterval(tick, 50);
  }

  /** 和音を 1 つだけ鳴らす(再生中は止める) */
  audition(midis: number[], stroke?: { up: boolean; muted: boolean; accent: boolean }) {
    this.halt();
    const ctx = this.init();
    this.buses!.guitar.gain.setTargetAtTime(1, ctx.currentTime, 0.005);
    const order = [...midis].sort((a, b) => (stroke?.up ? b - a : a - b));
    order.forEach((midi, i) => this.sound({
      side: 'guitar', midi, muted: stroke?.muted, gain: stroke?.accent ? 0.34 : 0.25, at: i * (stroke ? 0.01 : 0.02), until: stroke ? (stroke.muted ? 0.08 : 0.7) : 1.8,
    }, ctx.currentTime + 0.02));
  }

  stop() {
    this.halt();
    this.setSide(this.side);
  }

  private halt() {
    window.clearInterval(this.timer);
    this.request = null;
    for (const v of this.voices) try { v.stop(); } catch { /* すでに止まっている */ }
    this.voices.clear();
    if (this.ctx) this.setSide(this.side);
  }

  private sound(e: Event, origin: number) {
    const ctx = this.ctx!;
    const at = Math.max(ctx.currentTime, origin + e.at);
    const end = Math.max(at + 0.05, origin + e.until);
    const node = ctx.createBufferSource();
    node.buffer = this.buffer(e.midi, e.side, !!e.muted);
    const env = ctx.createGain();
    env.gain.setValueAtTime(e.gain, at);
    env.gain.setValueAtTime(e.gain, end);
    env.gain.setTargetAtTime(0, end, e.muted ? 0.015 : 0.04);
    node.connect(env).connect(this.buses![e.side]);
    node.start(at);
    node.stop(end + 0.3);
    this.voices.add(node);
    node.onended = () => { this.voices.delete(node); env.disconnect(); };
  }

  private buffer(midi: number, side: Side, muted: boolean): AudioBuffer {
    // ミュートは、こもった短い音で表す
    const brightness = muted ? 0.12 : side === 'source' ? 0.2 : 0.55;
    const key = `${brightness}/${midi}`;
    let b = this.buffers.get(key);
    if (!b) {
      const ctx = this.ctx!;
      const data = pluck(midi, ctx.sampleRate, brightness);
      b = ctx.createBuffer(1, data.length, ctx.sampleRate);
      b.copyToChannel(data as Float32Array<ArrayBuffer>, 0);
      this.buffers.set(key, b);
    }
    return b;
  }
}
