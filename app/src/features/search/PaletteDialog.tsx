import type { VNode } from 'preact';
import { useState } from 'preact/hooks';
import { useApp } from '../../app.ts';
import { Dialog } from '../../ui/Dialog.tsx';
import { Palette } from './Palette.tsx';
import { t } from './strings.ts';
import styles from './PaletteDialog.module.css';

/** Closes with what the person chose to do, so that it happens without a dialog in the way. */
export default function PaletteDialog(p: {
  close: (go: (() => void) | null) => void;
}): VNode | null {
  const vault = useApp().vault.value;
  const [query, setQuery] = useState('');
  if (!vault) return null;
  return (
    <Dialog title={t('title')} size="medium" onClose={() => p.close(null)}>
      <div class={styles.body}>
        <Palette
          vault={vault}
          query={query}
          onQuery={setQuery}
          onChoose={p.close}
          most={5}
          hasMore
          focusFirst
        />
      </div>
    </Dialog>
  );
}
