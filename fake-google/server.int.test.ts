import http from 'node:http';
import https from 'node:https';
import type { Socket } from 'node:net';
import tls from 'node:tls';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { FakeGoogle } from './index.ts';
import { startFakeServer } from './server.ts';

let server: Awaited<ReturnType<typeof startFakeServer>>;
let google: FakeGoogle;

beforeAll(async () => {
  server = await startFakeServer();
});
afterAll(() => server.close());
beforeEach(() => {
  google = new FakeGoogle({ now: () => Date.parse('2027-01-01T12:00:00Z') });
  server.use(google);
});

interface Reply {
  status: number;
  headers: http.IncomingHttpHeaders;
  body: string;
}

/** A request the way a browser sends it: CONNECT to the proxy, then TLS. */
function request(url: string, init: { headers?: Record<string, string>; body?: Buffer } = {}) {
  const { hostname, port, pathname, search } = new URL(url);
  const proxy = new URL(server.proxy);
  return new Promise<Reply>((resolve, reject) => {
    const connect = http.request({
      host: proxy.hostname,
      port: proxy.port,
      method: 'CONNECT',
      path: `${hostname}:${port || 443}`,
    });
    connect.on('error', reject);
    connect.on('connect', ({ statusCode }, socket: Socket) => {
      if (statusCode !== 200) return reject(new Error(`proxy ${statusCode}`));
      const method = init.body ? 'POST' : 'GET';
      const { headers } = init;
      const q = https.request(
        {
          host: hostname,
          path: `${pathname}${search}`,
          method,
          createConnection: () =>
            // The certificate is made at the start of the server, so nothing can vouch for it.
            tls.connect({ socket, servername: hostname, rejectUnauthorized: false }),
          ...(headers && { headers }),
        },
        (r) => {
          const chunks: Buffer[] = [];
          r.on('data', (c: Buffer) => chunks.push(c));
          r.on('error', reject);
          r.on('end', () =>
            resolve({
              status: r.statusCode!,
              headers: r.headers,
              body: Buffer.concat(chunks).toString(),
            }),
          );
        },
      );
      q.on('error', reject);
      q.end(init.body);
    });
    connect.end();
  });
}

const ABOUT = 'https://www.googleapis.com/drive/v3/about?fields=user';

describe('the fake server', () => {
  it('serves the fake in use on the hosts of Google', async () => {
    const ann = google.user('ann@gmail.com');
    const authorization = `Bearer ${google.token(ann, ['drive.file'])}`;
    const { status, headers, body } = await request(ABOUT, { headers: { authorization } });
    expect(status).toBe(200);
    expect(headers.date).toBe('Fri, 01 Jan 2027 12:00:00 GMT');
    expect(JSON.parse(body).user.emailAddress).toBe('ann@gmail.com');
    server.use(new FakeGoogle());
    expect((await request(ABOUT, { headers: { authorization } })).status).toBe(401);
    expect(server.blocked).toEqual([]);
  });

  it('carries bytes unchanged', async () => {
    const ann = google.user('ann@gmail.com');
    const body = Buffer.from(Uint8Array.from({ length: 2_000_000 }, (_, i) => (i * 7) % 256));
    const url =
      'https://www.googleapis.com/upload/drive/v3/files?uploadType=media&fields=md5Checksum,id';
    const reply = await request(url, {
      body,
      headers: {
        authorization: `Bearer ${google.token(ann, ['drive.file'])}`,
        'content-type': 'application/pdf',
      },
    });
    const { content } = google.files.get(JSON.parse(reply.body).id)!;
    expect(body.equals(content)).toBe(true);
  });

  it('refuses every other host, and names it', async () => {
    await expect(request('https://tracker.example/x')).rejects.toThrow('proxy 502');
    await expect(request('https://www.googleapis.com:8443/')).rejects.toThrow('proxy 502');
    const plain = await new Promise<number | undefined>((resolve, reject) => {
      const { hostname, port } = new URL(server.proxy);
      http
        .get({ host: hostname, port, path: 'http://plain.example/' }, (r) => {
          r.resume();
          resolve(r.statusCode);
        })
        .on('error', reject);
    });
    expect(plain).toBe(502);
    expect(server.blocked).toEqual([
      'tracker.example',
      'www.googleapis.com:8443',
      'http://plain.example/',
    ]);
    server.use(google);
    expect(server.blocked).toEqual([]);
  });

  it('serves added hosts as a stream until the next fake', async () => {
    server.route('api.ai.example', async (r) => {
      const { readable, writable } = new TransformStream();
      const writer = writable.getWriter();
      void writer
        .write(new TextEncoder().encode(`${r.method} `))
        .then(() => writer.write(new TextEncoder().encode(new URL(r.url).pathname)))
        .then(() => writer.close());
      return new Response(readable, { headers: { 'content-type': 'text/event-stream' } });
    });
    expect((await request('https://api.ai.example/v1')).body).toBe('GET /v1');
    server.use(google);
    await expect(request('https://api.ai.example/v1')).rejects.toThrow('proxy 502');
  });

  it('breaks the connection for a network fault', async () => {
    google.fail(() => true, 'network');
    await expect(request(ABOUT)).rejects.toThrow('socket hang up');
    expect(server.blocked).toEqual([]);
  });

  it('reports a request that Google does not know', async () => {
    const reply = await request('https://www.googleapis.com/drive/v3/nothing');
    expect(reply.status).toBe(501);
    expect(server.blocked).toEqual([expect.stringContaining('drive/v3/nothing')]);
  });

  it('sends every cookie of a page', async () => {
    const ann = google.user('ann@gmail.com');
    const next = encodeURIComponent('https://drive.google.com/file/d/x/view');
    const url = `https://accounts.google.com/ServiceLogin?continue=${next}&user=${ann.permissionId}`;
    const { status, headers } = await request(url);
    expect(status).toBe(302);
    expect(headers['set-cookie']).toEqual([expect.stringContaining('Domain=google.com')]);
  });
});
