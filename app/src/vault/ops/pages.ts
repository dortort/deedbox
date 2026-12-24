import type {
  FieldValue,
  FileEntry,
  PageItemIds,
  Reminder,
  ReminderState,
  ServiceAccount,
} from '../formats.ts';
import type { OpenVault } from '../open.ts';

export interface PageEditor {
  title(v: string): void;
  notes(v: string): void;
  type(v: string): void;
  archived(v: boolean): void;
  field(key: string, v: FieldValue | null, o?: { src?: string; by?: 'pipeline' }): void;
  connection(pageId: string, v: { auto: boolean; label?: string } | null): void;
  reminder(id: string, v: Reminder | null): void;
  reminderState(id: string, patch: Partial<ReminderState>): void;
  file(fileId: string, patch: Partial<FileEntry> | null): void;
  removed(fileId: string): void;
  folder(folderId: string, v: { slot?: string; accountId?: string } | null): void;
  order(id: string, position: number): void;
  account(id: string, v: ServiceAccount | null): void;
  accountNumber(id: string, v: string | null): void;
}

export function createPage(
  v: OpenVault,
  i: {
    type: string;
    title: string;
    fields?: Record<string, FieldValue>;
    id?: string;
    itemIds?: PageItemIds;
  },
): Promise<string> {
  throw new Error('not implemented');
}

export function editPage(
  v: OpenVault,
  pageId: string,
  change: (e: PageEditor) => void,
): Promise<void> {
  throw new Error('not implemented');
}

export function changeType(v: OpenVault, pageId: string, type: string): Promise<void> {
  throw new Error('not implemented');
}

export function archivePage(v: OpenVault, pageId: string, archived: boolean): Promise<void> {
  throw new Error('not implemented');
}

export function trashPage(v: OpenVault, pageId: string): Promise<void> {
  throw new Error('not implemented');
}

export function restorePage(v: OpenVault, pageId: string): Promise<void> {
  throw new Error('not implemented');
}

export function reorderPages(v: OpenVault, category: string, pageIds: string[]): Promise<void> {
  throw new Error('not implemented');
}
