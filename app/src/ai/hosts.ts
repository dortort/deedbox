import type { AiProvider } from './types.ts';

export const aiHosts: Readonly<Partial<Record<AiProvider['id'], readonly string[]>>> = {};
