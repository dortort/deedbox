import { Tokenizer } from '@huggingface/tokenizers';
import { MODEL, matrixPart, readMatrix, vectorOf } from './vectors.ts';
import type { FromWorker, ToWorker } from './vectors.ts';

const UNKNOWN = 1;

const post = (message: FromWorker, transfer: Transferable[] = []) =>
  self.postMessage(message, { transfer });

async function download(url: string): Promise<Response> {
  // oxlint-disable-next-line no-restricted-globals -- files of this site, not a call to Google
  const response = await fetch(url);
  if (!response.ok) throw new Error(`${url} answered ${response.status}`);
  return response;
}

async function load(base: string): Promise<(text: string) => Float32Array<ArrayBuffer>> {
  let done = 0;
  const total = MODEL.parts + 1;
  const step = <T>(value: T): T => {
    done += 1;
    post({ progress: done / total });
    return value;
  };
  const parts = Array.from({ length: MODEL.parts }, async (_, n) =>
    step(await (await download(base + matrixPart(n))).arrayBuffer()),
  );
  const [settings, ...bytes] = await Promise.all([
    download(base + MODEL.tokenizer).then(async (r) => step((await r.json()) as object)),
    ...parts,
  ]);
  const matrix = readMatrix(bytes, MODEL.dims);
  const tokenizer = new Tokenizer(settings, {});
  return (text) => {
    const { ids } = tokenizer.encode(text, { add_special_tokens: false });
    return vectorOf(
      matrix,
      ids.filter((id) => id !== UNKNOWN),
    );
  };
}

let loaded: Promise<(text: string) => Float32Array<ArrayBuffer>> | undefined;

async function start(folder: string): Promise<void> {
  loaded = load(folder);
  try {
    await loaded;
    post({ ready: true });
  } catch (error) {
    post({ failed: String(error) });
  }
}

async function answer(id: number, texts: readonly string[]): Promise<void> {
  const vectorOfText = await loaded;
  if (!vectorOfText) return;
  const vectors = texts.map(vectorOfText);
  post(
    { id, vectors },
    vectors.map(({ buffer }) => buffer),
  );
}

self.addEventListener('message', ({ data }: MessageEvent<ToWorker>) => {
  if ('load' in data) void start(data.load);
  else void answer(data.id, data.texts);
});
