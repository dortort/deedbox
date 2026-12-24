import { safeFileName } from '../core/fileName.ts';

/** Systems allow 255. The rest is for a number, and for programs that unpack into deep folders. */
const MAX_BYTES = 180;
/** Windows keeps these for devices, whatever comes after the first dot. */
const RESERVED = /^(con|prn|aux|nul|com[\d¹²³]|lpt[\d¹²³])(?=\.|$)/i;

const bytesOf = (text: string) => new TextEncoder().encode(text).length;

function shortened(text: string, max: number): string {
  let size = 0;
  let short = '';
  for (const char of text) {
    size += bytesOf(char);
    if (size > max) return short;
    short += char;
  }
  return text;
}

/** Windows drops them from the end of a name, and then cannot find the file. */
const withoutTail = (name: string) => name.replace(/[. ]+$/, '');

function split(name: string, isFile: boolean): [stem: string, ending: string] {
  const [, stem = name, ending = ''] = (isFile && /^(.+)(\.[^. ]{1,12})$/s.exec(name)) || [];
  return [stem, ending];
}

export interface Paths {
  file(folder: string, name: string, fallback: string): string;
  /** The path of the folder itself, to be given for what is in it. */
  folder(parent: string, name: string, fallback: string): string;
}

/** Gives everything in one archive a path of its own that any system can unpack. */
export function createPaths(): Paths {
  const taken = new Set<string>();

  function add(parent: string, text: string, fallback: string, isFile: boolean): string {
    // Macs take the two ways to write an é for one name, and with Windows also é and É.
    const plain = safeFileName(text.normalize('NFC'), fallback).replace(/\s+/g, ' ');
    const safe = withoutTail(plain).replace(RESERVED, '_$1');
    const [whole, ending] = split(safe, isFile);
    const stem = withoutTail(shortened(whole, MAX_BYTES - bytesOf(ending)));
    const at = parent && `${parent}/`;
    let path = `${at}${stem}${ending}`;
    for (let n = 2; taken.has(path.toLowerCase()); n++) path = `${at}${stem} (${n})${ending}`;
    taken.add(path.toLowerCase());
    return path;
  }

  return {
    file: (folder, name, fallback) => add(folder, name, fallback, true),
    folder: (parent, name, fallback) => add(parent, name, fallback, false),
  };
}
