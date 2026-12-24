import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import http from 'node:http';
import https from 'node:https';
import net from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { GOOGLE_HOSTS, UnmodelledError, type FakeGoogle } from './index.ts';

type Handler = (r: Request) => Promise<Response>;

function certificate(): { key: string; cert: string } {
  const dir = mkdtempSync(join(tmpdir(), 'fake-google-'));
  try {
    const [key, cert] = [join(dir, 'key.pem'), join(dir, 'cert.pem')];
    const args = ['req', '-x509', '-nodes', '-days', '2', '-subj', '/CN=fake-google'];
    args.push('-newkey', 'ec', '-pkeyopt', 'ec_paramgen_curve:prime256v1');
    args.push('-keyout', key, '-out', cert);
    execFileSync('openssl', args, { stdio: 'pipe' });
    return { key: readFileSync(key, 'utf8'), cert: readFileSync(cert, 'utf8') };
  } finally {
    rmSync(dir, { recursive: true });
  }
}

const listen = (server: net.Server) =>
  new Promise<number>((resolve) => {
    server.listen(0, '127.0.0.1', () => resolve((server.address() as net.AddressInfo).port));
  });

async function toRequest(q: http.IncomingMessage, signal: AbortSignal): Promise<Request> {
  const chunks: Buffer[] = [];
  for await (const chunk of q) chunks.push(chunk as Buffer);
  const headers = new Headers();
  for (let i = 0; i < q.rawHeaders.length; i += 2) {
    headers.append(q.rawHeaders[i]!, q.rawHeaders[i + 1]!);
  }
  const { method = 'GET' } = q;
  return new Request(`https://${q.headers.host}${q.url}`, {
    method,
    headers,
    signal,
    ...(method !== 'GET' && method !== 'HEAD' && { body: Buffer.concat(chunks) }),
  });
}

async function send(response: Response, r: http.ServerResponse): Promise<void> {
  for (const [name, value] of response.headers) {
    if (name !== 'set-cookie') r.setHeader(name, value);
  }
  const cookies = response.headers.getSetCookie();
  if (cookies.length > 0) r.setHeader('set-cookie', cookies);
  r.writeHead(response.status);
  if (response.body) await pipeline(Readable.fromWeb(response.body as never), r);
  else r.end();
}

export async function startFakeServer(): Promise<{
  /** For the browser context, together with `ignoreHTTPSErrors`. */
  proxy: string;
  /** Serves this fake from now on, and forgets the routes and blocked requests of the one before. */
  use(g: FakeGoogle): void;
  /** Hosts that were refused, and requests to Google that the fake does not model. */
  blocked: string[];
  route(host: string, h: Handler): void;
  close(): Promise<void>;
}> {
  let google: FakeGoogle | null = null;
  const blocked: string[] = [];
  const routes = new Map<string, Handler>();
  const allowed = (host: string) => GOOGLE_HOSTS.includes(host) || routes.has(host);

  const answer = async (q: http.IncomingMessage, r: http.ServerResponse) => {
    const gone = new AbortController();
    r.on('close', () => gone.abort());
    try {
      const request = await toRequest(q, gone.signal);
      const { hostname } = new URL(request.url);
      const handler = routes.get(hostname) ?? google?.handle.bind(google);
      if (!handler) throw new UnmodelledError('no fake is in use');
      await send(await handler(request), r);
    } catch (error) {
      if (gone.signal.aborted) return;
      if (error instanceof UnmodelledError) {
        blocked.push(`${q.method} https://${q.headers.host}${q.url}: ${error.message}`);
        r.writeHead(501, { 'content-type': 'text/plain', 'access-control-allow-origin': '*' });
        r.end(error.message);
        return;
      }
      if (!(error instanceof TypeError && error.message === 'Failed to fetch')) {
        blocked.push(`${q.method} https://${q.headers.host}${q.url}: ${String(error)}`);
      }
      q.socket.destroy();
    }
  };
  const tls = https.createServer(certificate(), (q, r) => void answer(q, r));
  const tlsPort = await listen(tls);

  const sockets = new Set<net.Socket>();
  const proxy = http.createServer((q, r) => {
    blocked.push(q.url ?? '');
    r.writeHead(502);
    r.end();
  });
  proxy.on('connect', (q: http.IncomingMessage, client: net.Socket, head: Buffer) => {
    const [host = '', port] = (q.url ?? '').split(':');
    sockets.add(client);
    client.on('close', () => sockets.delete(client));
    client.on('error', () => client.destroy());
    if (port !== '443' || !allowed(host)) {
      blocked.push(port === '443' ? host : `${host}:${port}`);
      client.end('HTTP/1.1 502 Bad Gateway\r\n\r\n');
      return;
    }
    const upstream = net.connect(tlsPort, '127.0.0.1', () => {
      client.write('HTTP/1.1 200 Connection Established\r\n\r\n');
      upstream.write(head);
      upstream.pipe(client);
      client.pipe(upstream);
    });
    upstream.on('error', () => client.destroy());
    client.on('close', () => upstream.destroy());
    upstream.on('close', () => client.destroy());
  });
  const proxyPort = await listen(proxy);

  return {
    proxy: `http://127.0.0.1:${proxyPort}`,
    use(g) {
      google = g;
      routes.clear();
      blocked.length = 0;
    },
    blocked,
    route: (host, h) => void routes.set(host, h),
    async close() {
      for (const socket of sockets) socket.destroy();
      tls.closeAllConnections();
      proxy.closeAllConnections();
      await Promise.all(
        [tls, proxy].map((server) => new Promise((resolve) => server.close(resolve))),
      );
    },
  };
}
