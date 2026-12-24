import { renderPdf } from '../pdf/render.ts';
import type { OpenVault } from '../vault/open.ts';
import { summaryDoc } from './document/document.ts';
import { createTexts } from './document/texts.ts';

export interface SummaryOptions {
  /** Whether account numbers, codes and passwords are printed. */
  sensitive: boolean;
  /** Prints what the locked fields cover as "Locked", also while they are open on this device. */
  keepLocked?: boolean;
  /** Between 0 and 1. The first call comes late, once the pages have been laid out. */
  onProgress?: (fraction: number) => void;
}

/** The whole household as one PDF. */
export async function buildSummary(
  v: OpenVault,
  { keepLocked = false, onProgress, sensitive }: SummaryOptions,
  signal: AbortSignal,
): Promise<Blob> {
  signal.throwIfAborted();
  const contents = { sensitive, keepLocked };
  const texts = await createTexts(v, contents);
  signal.throwIfAborted();
  return renderPdf(summaryDoc(v, texts, contents), signal, onProgress);
}
