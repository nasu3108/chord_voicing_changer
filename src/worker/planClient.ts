import { makePlan, type PlanInput, type PlanItem } from '../core/engine';
import PlanWorker from './plan.worker?worker&inline';

type Callback = (plan: PlanItem[]) => void;

/** 重い計算をワーカーに任せる。ワーカーが使えない環境では、同じ計算をその場で行う */
export class PlanClient {
  private worker: Worker | null = null;
  private id = 0;
  private waiting: { input: PlanInput; done: Callback } | null = null;

  constructor() {
    try {
      this.worker = new PlanWorker();
      this.worker.onmessage = (e: MessageEvent<{ id: number; plan: PlanItem[] }>) => {
        // 古い依頼の結果は捨てる
        if (e.data.id !== this.id || !this.waiting) return;
        const { done } = this.waiting;
        this.waiting = null;
        done(e.data.plan);
      };
      this.worker.onerror = () => {
        this.worker = null;
        const w = this.waiting;
        this.waiting = null;
        if (w) w.done(makePlan(w.input));
      };
    } catch {
      this.worker = null;
    }
  }

  request(input: PlanInput, done: Callback) {
    this.id++;
    if (!this.worker) { done(makePlan(input)); return; }
    this.waiting = { input, done };
    this.worker.postMessage({ id: this.id, input });
  }

  dispose() { this.worker?.terminate(); this.worker = null; this.waiting = null; }
}
