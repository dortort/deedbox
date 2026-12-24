import { execFile } from 'node:child_process';
import { mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, relative } from 'node:path';
import { promisify } from 'node:util';

const run = promisify(execFile);

/** What Info-ZIP makes of an archive, after its own check of it. By path. */
export async function unpack(zip: Uint8Array): Promise<Map<string, Buffer>> {
  const folder = await mkdtemp(join(tmpdir(), 'deedbox-zip-'));
  try {
    const archive = join(folder, 'archive.zip');
    const inside = join(folder, 'inside');
    await writeFile(archive, zip);
    const env = { ...process.env, LC_ALL: 'C.UTF-8' };
    await run('unzip', ['-tq', archive], { env });
    await run('unzip', ['-q', archive, '-d', inside], { env });
    const found = await readdir(inside, { recursive: true, withFileTypes: true });
    const files = found.filter((entry) => entry.isFile());
    return new Map(
      await Promise.all(
        files.map(async ({ name, parentPath }) => {
          const path = join(parentPath, name);
          return [relative(inside, path), await readFile(path)] as const;
        }),
      ),
    );
  } finally {
    await rm(folder, { recursive: true });
  }
}
