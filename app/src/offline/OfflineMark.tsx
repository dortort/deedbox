import type { VNode } from 'preact';
import { Badge } from '../ui/Badge.tsx';
import { onDevice } from './copies.ts';
import { t } from './strings.ts';

/** Stands beside a document that this device can show without a connection. */
export function OfflineMark(p: { fileId: string }): VNode | null {
  return onDevice.value.has(p.fileId) ? <Badge tone="ok">{t('available')}</Badge> : null;
}
