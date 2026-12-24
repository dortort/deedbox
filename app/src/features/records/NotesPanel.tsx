import type { VNode } from 'preact';
import type { SlotProps } from '../../feature.ts';
import { TextArea } from '../../ui/TextArea.tsx';
import { pathKey } from './drafts.ts';
import { canEdit } from './rights.ts';
import { SaveProblem } from './SaveProblem.tsx';
import { t } from './strings.ts';
import { useDrafts } from './useDrafts.ts';
import styles from './records.module.css';

export default function NotesPanel(p: SlotProps['page.section']): VNode {
  const { page, vault } = p;
  const drafts = useDrafts(vault, page, 'notesChanged');
  const typed = drafts.values.value.get(pathKey(['notes']));
  const stored = page.doc.notes.v ?? '';
  if (!canEdit(vault, page) && typed === undefined) {
    if (!stored) return <p class={styles.muted}>{t('noNotes')}</p>;
    return <p class={styles.notes}>{stored}</p>;
  }
  return (
    <div class={styles.panel}>
      <SaveProblem drafts={drafts} />
      <TextArea
        label={t('notes')}
        hideLabel
        rows={4}
        value={typeof typed === 'string' ? typed : stored}
        onChange={(value) => drafts.put(['notes'], value)}
        onBlur={() => void drafts.end()}
      />
    </div>
  );
}
