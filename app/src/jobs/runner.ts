import type { ReadonlySignal } from '@preact/signals';
import type { JobDef } from '../feature.ts';
import type { OpenVault } from '../vault/open.ts';

export type JobState = {
  status: 'idle' | 'running' | 'failed';
  lastRun: string | null;
  error?: string;
};

export interface Jobs {
  request(id: string): Promise<void>;
  state: ReadonlySignal<Record<string, JobState>>;
  stop(): void;
}

export function createJobs(v: OpenVault, defs: JobDef[]): Jobs {
  throw new Error('not implemented');
}
