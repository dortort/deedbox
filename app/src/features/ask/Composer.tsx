import type { VNode } from 'preact';
import { useEffect, useId, useRef, useState } from 'preact/hooks';
import type { AiProvider } from '../../ai/types.ts';
import { toast } from '../../shell/toasts.tsx';
import { Button, buttonClass } from '../../ui/Button.tsx';
import { Icon } from '../../ui/Icon.tsx';
import { IconButton } from '../../ui/IconButton.tsx';
import { Spinner } from '../../ui/Spinner.tsx';
import { TextArea } from '../../ui/TextArea.tsx';
import { useUnsaved } from '../../ui/useUnsaved.ts';
import { ACCEPT, refusalOf, withType } from '../../uploads/accept.ts';
import type { OpenVault } from '../../vault/open.ts';
import { findDuplicate, uploadTo } from '../../vault/ops/files.ts';
import { whereItGoes } from './Provider.tsx';
import { t } from './strings.ts';
import styles from './ask.module.css';

interface Added {
  key: string;
  name: string;
  /** Null while the file is on its way to the Inbox. */
  id: string | null;
}

/** Puts files in the Inbox, unless the household has them already. */
function useFiles(vault: OpenVault) {
  const [files, setFiles] = useState<Added[]>([]);
  const uploadsRef = useRef(new Map<string, AbortController>());
  useEffect(() => {
    const uploads = uploadsRef.current;
    return () => {
      for (const abort of uploads.values()) abort.abort();
    };
  }, []);

  function leaveOut(key: string): void {
    uploadsRef.current.get(key)?.abort();
    setFiles((now) => now.filter((file) => file.key !== key));
  }

  async function add(picked: File): Promise<void> {
    const { name } = picked;
    const refusal = refusalOf(picked);
    if (refusal) return toast(t(refusal === 'type' ? 'wrongType' : 'tooLarge', { name }));
    const file = withType(picked);
    const key = crypto.randomUUID();
    const abort = new AbortController();
    uploadsRef.current.set(key, abort);
    setFiles((now) => [...now, { key, name, id: null }]);
    try {
      const known = await findDuplicate(vault, file);
      const { signal } = abort;
      const upload = () => uploadTo(vault, { to: 'inbox' }, file, { source: 'upload', signal });
      const id = known?.id ?? (await upload());
      setFiles((now) => now.map((one) => (one.key === key ? { ...one, id } : one)));
    } catch (error) {
      if (abort.signal.aborted) return;
      console.warn(error);
      leaveOut(key);
      toast(t('uploadFailed', { name }));
    } finally {
      uploadsRef.current.delete(key);
    }
  }
  return { files, add, leaveOut, clear: () => setFiles([]) };
}

export function Composer(p: {
  vault: OpenVault;
  ai: AiProvider;
  /** In a chat that has begun, where the answers need the room. */
  isFollowUp?: true;
  /** Rejects when the question could not be kept. */
  onAsk: (question: { text: string; files: string[] }) => Promise<unknown>;
  /** While an answer is on its way. */
  onStop?: (() => void) | undefined;
}): VNode {
  const { ai, onAsk, onStop, vault } = p;
  const id = useId();
  const [text, setText] = useState('');
  const [isSaving, setSaving] = useState(false);
  const { add, clear, files, leaveOut } = useFiles(vault);
  useUnsaved(text.trim() !== '' || files.length > 0);
  const isReady = text.trim() !== '' && files.every((file) => file.id !== null);

  const submit = async () => {
    if (!isReady || isSaving || onStop) return;
    setSaving(true);
    try {
      await onAsk({ text: text.trim(), files: files.flatMap((file) => file.id ?? []) });
      setText('');
      clear();
    } catch (error) {
      console.warn(error);
      toast(t('notSaved'));
    }
    setSaving(false);
  };

  return (
    <form
      class={styles.composer}
      onSubmit={(event) => {
        event.preventDefault();
        void submit();
      }}
    >
      <TextArea
        label={t('question')}
        hideLabel
        rows={p.isFollowUp ? 1 : 2}
        value={text}
        onChange={setText}
        placeholder={t(p.isFollowUp ? 'followUp' : 'placeholder')}
        enterkeyhint="send"
        onKeyDown={(event) => {
          // While an input method is composing, Enter chooses a word.
          if (event.key !== 'Enter' || event.shiftKey || event.isComposing) return;
          event.preventDefault();
          void submit();
        }}
      />
      {files.length > 0 && (
        <ul class={styles.files}>
          {files.map((file) => (
            <li key={file.key}>
              {file.id === null ? <Spinner /> : <Icon name="file" />}
              <span>{file.id === null ? t('uploading', { name: file.name }) : file.name}</span>
              <IconButton
                icon="close"
                label={t('leaveOut', { name: file.name })}
                onClick={() => leaveOut(file.key)}
              />
            </li>
          ))}
        </ul>
      )}
      <div class={styles.buttons}>
        {vault.role !== 'partial' && vault.editable.value && (
          <>
            <input
              id={`${id}-files`}
              type="file"
              class="visually-hidden"
              multiple
              accept={ACCEPT}
              aria-describedby={`${id}-help`}
              onChange={(event) => {
                const picked = [...(event.currentTarget.files ?? [])];
                // Choosing the same file again must count as a change.
                event.currentTarget.value = '';
                for (const file of picked) void add(file);
              }}
            />
            <label for={`${id}-files`} class={buttonClass('quiet')}>
              <Icon name="upload" />
              {t('attach')}
            </label>
            <span id={`${id}-help`} hidden>
              {t('attachHelp')}
            </span>
          </>
        )}
        {onStop ? (
          <Button icon="close" onClick={onStop}>
            {t('stop')}
          </Button>
        ) : (
          <Button type="submit" variant="primary" icon="ask" busy={isSaving} disabled={!isReady}>
            {t('send')}
          </Button>
        )}
      </div>
      <p class={styles.small}>
        {whereItGoes(ai)} {t('check')}
      </p>
    </form>
  );
}
