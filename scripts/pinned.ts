import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

export function sha256(...parts: Uint8Array[]): string {
  const hash = createHash('sha256');
  for (const part of parts) hash.update(part);
  return hash.digest('hex');
}

/** A file from the network that must be the one with this hash. It is kept for the next build. */
export async function pinnedFile(url: string, hash: string, cacheDir: string): Promise<Buffer> {
  const file = join(cacheDir, hash);
  if (existsSync(file)) {
    const cached = readFileSync(file);
    if (sha256(cached) === hash) return cached;
  }
  const response = await fetch(url);
  if (!response.ok) throw new Error(`${url} answered ${response.status}`);
  const bytes = Buffer.from(await response.arrayBuffer());
  if (sha256(bytes) !== hash) throw new Error(`${url} is not the file that was pinned`);
  // Tests that run at the same time must not read half a file.
  const unfinished = `${file}.${process.pid}`;
  mkdirSync(cacheDir, { recursive: true });
  writeFileSync(unfinished, bytes);
  renameSync(unfinished, file);
  return bytes;
}
