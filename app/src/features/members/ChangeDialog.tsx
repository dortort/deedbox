import type { ComponentChildren, VNode } from 'preact';
import { useState } from 'preact/hooks';
import { FromAround } from '../../sharing/FromAround.tsx';
import { changeMember } from '../../sharing/members.ts';
import { patchMember } from '../../sharing/roster.ts';
import { toast } from '../../shell/toasts.tsx';
import { Banner } from '../../ui/Banner.tsx';
import { FormDialog } from '../../ui/FormDialog.tsx';
import type { Member } from '../../vault/formats.ts';
import type { OpenVault } from '../../vault/open.ts';
import { AccessForm, hasProblem, NO_PROBLEMS, problemsWith } from './AccessForm.tsx';
import type { AccessValue } from './AccessForm.tsx';
import { failureOf } from './failure.ts';
import { dayOf, endOfDay } from './parts.ts';
import { t } from './strings.ts';

export default function ChangeDialog(p: {
  vault: OpenVault;
  memberId: string;
  member: Member;
  close: (result: null) => void;
}): VNode {
  const { vault: v, memberId } = p;
  // What it was when the dialog opened, however far a failed attempt got.
  const [member] = useState(p.member);
  const [access, setAccess] = useState<AccessValue>({
    role: member.role === 'full' ? 'full' : 'partial',
    scope: member.scope,
    until: dayOf(member.expiresAt),
    pageId: member.pageId,
  });
  const [isTried, setTried] = useState(false);
  const [failed, setFailed] = useState<ComponentChildren>(t('changeFailed'));
  const name = member.name || member.email;

  const problems = problemsWith(v, access);
  const validate = () => {
    setTried(true);
    return !hasProblem(problems);
  };
  const submit = async () => {
    const { role, scope, until, pageId } = access;
    const isSameDay = until === dayOf(member.expiresAt);
    const expiresAt = isSameDay ? member.expiresAt : until === '' ? null : endOfDay(until);
    try {
      await changeMember(v, memberId, { role, scope, expiresAt });
      if (pageId !== member.pageId) await patchMember(v, memberId, { pageId });
    } catch (error) {
      const { isFromAround, text } = failureOf(v, error, t('changeFailed'), role);
      setFailed(isFromAround ? <FromAround vault={v} /> : text);
      throw error;
    }
    toast(t('changed', { name }));
    p.close(null);
  };
  const isNarrowed = member.role === 'full' && access.role === 'partial';
  return (
    <FormDialog
      title={t('changeTitle', { name })}
      submit={t('save')}
      failed={failed}
      validate={validate}
      onSubmit={submit}
      onClose={() => p.close(null)}
    >
      <AccessForm
        vault={v}
        value={access}
        problems={isTried ? problems : NO_PROBLEMS}
        onChange={setAccess}
      />
      {isNarrowed && (
        <Banner>
          <p>{t('narrowNote')}</p>
          {v.app.config.calendar && <p>{t('calendarNote')}</p>}
        </Banner>
      )}
    </FormDialog>
  );
}
