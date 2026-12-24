import { expect, it } from 'vitest';
import { parseMultipart } from './upload.ts';

const bytes = (text: string) => new TextEncoder().encode(text);

it('splits metadata and binary content, whatever bytes the content has', () => {
  const content = '\r\n--no\r\n\r\n\0x';
  const body =
    `--b 1\r\nContent-Type: application/json\r\n\r\n{"name":"é"}\r\n` +
    `--b 1\r\nContent-Type: image/png\r\n\r\n${content}\r\n--b 1--`;
  const { json, media } = parseMultipart('multipart/related; boundary="b 1"', bytes(body));
  expect(JSON.parse(json)).toEqual({ name: 'é' });
  expect(media).toEqual({ type: 'image/png', bytes: bytes(content) });
});

it('refuses a body without two parts', () => {
  const type = 'multipart/related; boundary=b';
  expect(() => parseMultipart(type, bytes('--b\r\n\r\n{}\r\n--b--'))).toThrow('two parts');
  expect(() => parseMultipart('multipart/related', bytes(''))).toThrow('boundary');
});
