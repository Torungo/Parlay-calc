import { summarize, type Joint, type Summary } from '../engine/joint';
import type { NbaState } from '../engine/nba';
import type { NflState } from '../engine/nfl';
import { runSim } from '../pipeline';
import type { LiveBase } from '../types';

export type SimJob = { key: string; base: LiveBase; seed: number; state: NflState | NbaState };
export type SimDone = { key: string; joint: Joint; summary: Summary };

self.onmessage = (e: MessageEvent<SimJob>) => {
  const { key, base, seed, state } = e.data;
  const { joint } = runSim(base, seed, state);
  self.postMessage({ key, joint, summary: summarize(joint) } satisfies SimDone);
};
