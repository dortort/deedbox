import type { FakeGoogle } from './index.ts';

export function startFakeServer(): Promise<{
  proxy: string;
  use(g: FakeGoogle): void;
  blocked: string[];
  route(host: string, h: (r: Request) => Promise<Response>): void;
  close(): Promise<void>;
}> {
  throw new Error('not implemented');
}
