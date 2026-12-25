import { ACCEPTED_TYPES, MAX_FILE_BYTES } from '@deedbox/registry/validators.ts';

export type Refusal = 'type' | 'size';

function extensionOf(name: string): string {
  return /\.([^.]+)$/.exec(name)?.[1]?.toLowerCase() ?? '';
}

/** The name decides, because browsers know the type of some files only on some systems. */
function typeOf({ name, type }: Pick<File, 'name' | 'type'>): string | undefined {
  const ext = extensionOf(name);
  return ACCEPTED_TYPES.find((known) => (ext ? known.ext.includes(ext) : known.mime === type))
    ?.mime;
}

export function refusalOf(file: Pick<File, 'name' | 'type' | 'size'>): Refusal | null {
  if (typeOf(file) === undefined) return 'type';
  return file.size > MAX_FILE_BYTES ? 'size' : null;
}

/** For the `accept` attribute of a file input. */
export const ACCEPT = ACCEPTED_TYPES.flatMap(({ ext }) => ext.map((e) => `.${e}`)).join(',');

/**
 * Gives a file the type its name stands for. A web page can pass on a file with any other, and what
 * is shown and stored later goes by the type.
 */
export function withType(file: File): File {
  const type = typeOf(file);
  if (type === undefined || type === file.type) return file;
  return new File([file], file.name, { type, lastModified: file.lastModified });
}
