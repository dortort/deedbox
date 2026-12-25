import { formatBytes } from '../../i18n/format.ts';
import { MOST_BYTES } from '../../scan/assemble.ts';
import type { ScanDraft } from '../../scan/draft.ts';
import type { Quad } from '../../scan/geometry.ts';
import { NotAPhoto } from '../../scan/problem.ts';
import { findCorners } from '../../scan/scanner.ts';
import { attempt } from '../../shell/attempt.ts';
import { t } from './strings.ts';

const isHeic = ({ name, type }: File) => /hei[cf]/i.test(type) || /\.hei[cf]$/i.test(name);

function refusal(photo: File): string {
  return t(isHeic(photo) ? 'heic' : 'notAPhoto', { name: photo.name });
}

/** Adds photos in their order, or puts the first one in the place of a page. Gives what was refused. */
export async function addPhotos(
  scan: ScanDraft,
  photos: readonly File[],
  retaken: string | null,
): Promise<string[]> {
  const refused: string[] = [];
  for (const photo of retaken === null ? photos : photos.slice(0, 1)) {
    if (photo.size > MOST_BYTES) {
      refused.push(t('tooLarge', { name: photo.name, size: formatBytes(MOST_BYTES) }));
      continue;
    }
    let corners: Quad | null;
    try {
      corners = await findCorners(photo);
    } catch (error) {
      if (!(error instanceof NotAPhoto)) throw error;
      refused.push(refusal(photo));
      continue;
    }
    await attempt(
      () => (retaken === null ? scan.add(photo, corners) : scan.retake(retaken, photo, corners)),
      t('notKept'),
    );
  }
  return refused;
}
