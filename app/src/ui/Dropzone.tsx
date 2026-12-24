import type { ComponentChildren, VNode } from 'preact';
import { useId, useRef, useState } from 'preact/hooks';
import { Icon } from './Icon.tsx';
import styles from './Dropzone.module.css';

function hasFiles(event: DragEvent): boolean {
  return event.dataTransfer?.types.includes('Files') ?? false;
}

/** The file input is the control. Dropping is a shortcut for a mouse, and any type can be dropped. */
export function Dropzone(p: {
  /** What the button says, for example 'Choose files'. */
  label: string;
  accept?: string;
  multiple?: boolean;
  onFiles: (files: File[]) => void;
  children?: ComponentChildren;
}): VNode {
  const id = useId();
  const depthRef = useRef(0);
  const [over, setOver] = useState(false);

  const give = (files: FileList | null | undefined) => {
    const all = [...(files ?? [])];
    if (all.length > 0) p.onFiles(p.multiple ? all : all.slice(0, 1));
  };
  // Every child the pointer crosses sends its own enter and leave.
  const move = (by: number) => {
    depthRef.current += by;
    setOver(depthRef.current > 0);
  };

  return (
    <div
      class={`${styles.zone} ${over ? styles.over : ''}`}
      onDragEnter={(event) => hasFiles(event) && move(1)}
      onDragLeave={(event) => hasFiles(event) && move(-1)}
      onDragOver={(event) => hasFiles(event) && event.preventDefault()}
      onDrop={(event) => {
        if (!hasFiles(event)) return;
        event.preventDefault();
        move(-depthRef.current);
        give(event.dataTransfer?.files);
      }}
    >
      <input
        id={id}
        type="file"
        class={`visually-hidden ${styles.input}`}
        accept={p.accept}
        multiple={p.multiple}
        onChange={(event) => {
          give(event.currentTarget.files);
          // Choosing the same file again must count as a change.
          event.currentTarget.value = '';
        }}
      />
      <label for={id} class={styles.label}>
        <Icon name="upload" />
        {p.label}
      </label>
      {p.children && <div class={styles.text}>{p.children}</div>}
    </div>
  );
}
