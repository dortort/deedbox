import type { VNode } from 'preact';
import { useState } from 'preact/hooks';
import { replaceScan } from '../../inbox/replace.ts';
import { formatBytes } from '../../i18n/format.ts';
import { navigate } from '../../shell/router.ts';
import { toast } from '../../shell/toasts.tsx';
import { Banner } from '../../ui/Banner.tsx';
import { Button } from '../../ui/Button.tsx';
import { Dropzone } from '../../ui/Dropzone.tsx';
import { FormDialog } from '../../ui/FormDialog.tsx';
import { Progress } from '../../ui/Progress.tsx';
import { ACCEPT, refusalOf, withType } from '../../uploads/accept.ts';
import type { VaultFile } from '../../vault/model.ts';
import type { OpenVault } from '../../vault/open.ts';
import { t } from './strings.ts';

/** Puts a better scan in the place of one that was hard to read. */
export default function ReplaceDialog(p: {
  vault: OpenVault;
  file: VaultFile;
  close: (isDone: true | null) => void;
}): VNode {
  const { close, file, vault } = p;
  const [scan, setScan] = useState<File | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [sent, setSent] = useState<number | null>(null);

  const choose = ([chosen]: File[]) => {
    if (!chosen) return;
    const refusal = refusalOf(chosen);
    setProblem(refusal && (refusal === 'type' ? t('wrongKind') : t('tooLarge')));
    setScan(refusal ? null : withType(chosen));
  };
  const submit = async () => {
    if (!scan) return;
    setSent(0);
    try {
      await replaceScan(vault, file, scan, setSent);
    } finally {
      setSent(null);
    }
    toast(t('replaced'));
    close(true);
    navigate(`/inbox/${file.id}`);
  };

  return (
    <FormDialog
      title={t('replaceTitle', { name: file.item.name })}
      submit={t('replaceConfirm')}
      failed={t('replaceFailed')}
      validate={() => {
        if (!scan && !problem) setProblem(t('chooseScan'));
        return scan !== null;
      }}
      onSubmit={submit}
      onClose={() => close(null)}
    >
      <p>{t('replaceBody')}</p>
      <Dropzone label={t('chooseFile')} accept={ACCEPT} onFiles={choose}>
        {scan && <p>{t('chosenFile', { name: scan.name, size: formatBytes(scan.size) })}</p>}
      </Dropzone>
      <p>
        <Button
          icon="camera"
          onClick={() => {
            close(null);
            navigate(`/scan?${new URLSearchParams({ replace: file.id })}`);
          }}
        >
          {t('replaceWithCamera')}
        </Button>
      </p>
      {problem && <Banner tone="danger">{problem}</Banner>}
      {sent !== null && <Progress label={t('replacing')} value={sent} max={scan?.size ?? 1} />}
    </FormDialog>
  );
}
