import type { Probe } from './probe.ts';
import { inOrder } from './report.ts';

const modules = import.meta.glob<{ default: Probe[] }>('../**/*.probe.ts', { eager: true });

/** Every probe of the app: a package adds one as `*.probe.ts` beside the code it is about. */
export const allProbes = inOrder(Object.values(modules).flatMap((module) => module.default));
