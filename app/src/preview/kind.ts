export type PreviewKind = 'pdf' | 'image' | 'text';

/** What every supported browser draws. SVG and HTML are left out, because both can hold scripts. */
const KINDS: Record<string, PreviewKind> = {
  'application/pdf': 'pdf',
  'image/gif': 'image',
  'image/jpeg': 'image',
  'image/png': 'image',
  'image/webp': 'image',
  'text/csv': 'text',
  'text/markdown': 'text',
  'text/plain': 'text',
};

/** The whole file has to fit in memory to be shown. */
export const MAX_PREVIEW_BYTES = 200 * 1000 ** 2;

export function previewKind(mimeType: string): PreviewKind | null {
  const type = mimeType.split(';')[0]?.trim().toLowerCase() ?? '';
  return Object.hasOwn(KINDS, type) ? (KINDS[type] ?? null) : null;
}
