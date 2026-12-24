import { makePlan, type PlanInput } from '../core/engine';

self.onmessage = (e: MessageEvent<{ id: number; input: PlanInput }>) => {
  self.postMessage({ id: e.data.id, plan: makePlan(e.data.input) });
};
