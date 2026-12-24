import type { App } from '../../app.ts';

/** An allowlist, because `ai.json` holds the person's keys. */
const EXPORTED = /^(?:prefs\.json|chat-[\w-]+\.json|views\.jsonl)$/;

export interface PrivateExport {
  exportedAt: string;
  /** By the name each file has in the app-data folder. */
  files: Record<string, unknown>;
}

/** What Disconnect would delete, for the person to keep. */
export async function exportPrivate(app: App): Promise<PrivateExport> {
  const names = [...new Set(await app.private.names(''))].filter((name) => EXPORTED.test(name));
  const read = async (name: string) =>
    name.endsWith('.jsonl') ? app.private.log(name).read() : app.private.doc(name).load();
  const files = await Promise.all(
    names.toSorted().map(async (name) => [name, await read(name)] as const),
  );
  const exportedAt = new Date(app.clock.now()).toISOString();
  return { exportedAt, files: Object.fromEntries(files) };
}
