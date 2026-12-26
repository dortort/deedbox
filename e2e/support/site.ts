import { existsSync, readFileSync, statSync } from 'node:fs';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { extname, join, normalize } from 'node:path';

const TYPES: Record<string, string> = {
  '.css': 'text/css',
  '.html': 'text/html; charset=utf-8',
  '.ico': 'image/x-icon',
  '.js': 'text/javascript',
  '.json': 'application/json',
  '.mjs': 'text/javascript',
  '.mp4': 'video/mp4',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.txt': 'text/plain; charset=utf-8',
  '.vtt': 'text/vtt; charset=utf-8',
  '.wasm': 'application/wasm',
  '.webmanifest': 'application/manifest+json',
  '.webp': 'image/webp',
  '.xml': 'application/xml',
};

export interface Site {
  origin: string;
  /** What the build put at this address. */
  read(path: string): string;
  /** Serves something else there, as a new release or an attacker would. */
  replace(path: string, body: string): void;
  restore(): void;
  close(): Promise<void>;
}

/** Serves a build the way GitHub Pages does. */
export async function serveSite(dir: string): Promise<Site> {
  if (!existsSync(join(dir, 'app/index.html'))) {
    throw new Error(`${dir} is not built. Run pnpm build and pnpm build:full first.`);
  }
  const replaced = new Map<string, string>();
  const fileAt = (path: string) =>
    join(dir, normalize(path), path.endsWith('/') ? 'index.html' : '');
  const server = createServer((request, response) => {
    const path = decodeURIComponent(new URL(request.url ?? '/', 'http://localhost').pathname);
    const file = fileAt(path);
    const body = replaced.get(path) ?? (isFile(file) ? readFileSync(file) : undefined);
    const type = TYPES[path.endsWith('/') ? '.html' : extname(path)] ?? 'application/octet-stream';
    // A browser that kept an attacker's file would not ask again for the real one.
    const caching = replaced.has(path) ? 'no-store' : 'max-age=600';
    if (body !== undefined) {
      response.writeHead(200, { 'content-type': type, 'cache-control': caching }).end(body);
      return;
    }
    const missing = join(dir, '404.html');
    response.writeHead(404, { 'content-type': 'text/html; charset=utf-8' });
    response.end(isFile(missing) ? readFileSync(missing) : 'Not found');
  });
  await new Promise<void>((resolve) => {
    server.listen(0, '127.0.0.1', resolve);
  });
  return {
    origin: `http://localhost:${(server.address() as AddressInfo).port}`,
    read: (path) => readFileSync(fileAt(path), 'utf8'),
    replace: (path, body) => void replaced.set(path, body),
    restore: () => replaced.clear(),
    async close() {
      server.closeAllConnections();
      await new Promise((resolve) => {
        server.close(resolve);
      });
    },
  };
}

function isFile(path: string): boolean {
  return statSync(path, { throwIfNoEntry: false })?.isFile() ?? false;
}
