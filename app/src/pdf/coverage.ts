/** Whether a font can draw a character. */
export type Coverage = (codePoint: number) => boolean;

const UNICODE = 0;
const WINDOWS = 3;

/** Reads the `cmap` table of a TrueType font, in its two Unicode formats. */
export function coverageOf(font: Uint8Array): Coverage {
  const view = new DataView(font.buffer, font.byteOffset, font.byteLength);
  const covers = subtables(view, tableAt(view, 'cmap')).flatMap((at) => {
    const format = view.getUint16(at);
    if (format === 4) return [segments(view, at)];
    return format === 12 ? [groups(view, at)] : [];
  });
  return (codePoint) => covers.some((has) => has(codePoint));
}

function tableAt(view: DataView, name: string): number {
  const count = view.getUint16(4);
  for (let i = 0; i < count; i++) {
    const at = 12 + i * 16;
    const tag = String.fromCharCode(...[0, 1, 2, 3].map((byte) => view.getUint8(at + byte)));
    if (tag === name) return view.getUint32(at + 8);
  }
  throw new Error(`the font has no ${name} table`);
}

function subtables(view: DataView, cmap: number): number[] {
  return Array.from({ length: view.getUint16(cmap + 2) }, (_, i) => cmap + 4 + i * 8)
    .filter((at) => [UNICODE, WINDOWS].includes(view.getUint16(at)))
    .map((at) => cmap + view.getUint32(at + 4));
}

function segments(view: DataView, at: number): Coverage {
  const size = view.getUint16(at + 6);
  const ends = at + 14;
  const starts = ends + size + 2;
  const deltas = starts + size;
  const offsets = deltas + size;
  return (code) => {
    if (code > 0xffff) return false;
    for (let i = 0; i < size; i += 2) {
      if (code > view.getUint16(ends + i)) continue;
      const start = view.getUint16(starts + i);
      if (code < start) return false;
      const delta = view.getUint16(deltas + i);
      const offset = view.getUint16(offsets + i);
      // The format counts from where the offset itself stands.
      const glyph = offset === 0 ? code : view.getUint16(offsets + i + offset + (code - start) * 2);
      return glyph !== 0 && ((glyph + delta) & 0xffff) !== 0;
    }
    return false;
  };
}

function groups(view: DataView, at: number): Coverage {
  const count = view.getUint32(at + 12);
  return (code) => {
    for (let i = 0; i < count; i++) {
      const group = at + 16 + i * 12;
      if (code > view.getUint32(group + 4)) continue;
      const start = view.getUint32(group);
      return code >= start && view.getUint32(group + 8) + (code - start) !== 0;
    }
    return false;
  };
}
