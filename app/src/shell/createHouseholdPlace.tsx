import type { ComponentChildren, VNode } from 'preact';
import type { Permission } from '../google/drive.ts';
import { Avatar } from '../ui/Avatar.tsx';
import { Badge } from '../ui/Badge.tsx';
import { Banner } from '../ui/Banner.tsx';
import { Button, buttonClass } from '../ui/Button.tsx';
import { Checkbox } from '../ui/Checkbox.tsx';
import { Icon } from '../ui/Icon.tsx';
import { Spinner } from '../ui/Spinner.tsx';
import { onlyReads } from '../vault/sharedDrive.ts';
import type { HouseholdPlace } from '../vault/sharedDrive.ts';
import { t } from './strings.ts';
import styles from './createHousehold.module.css';

const SHARED_DRIVES = 'https://drive.google.com/drive/shared-drives';

/** What is known of the folder to make the household in. */
export type Chosen =
  | { state: 'none' }
  | { state: 'looking' }
  | { state: 'failed'; message: string }
  | { state: 'found'; place: HouseholdPlace };

export interface Agreed {
  /** Everybody with access gets full access to the household. */
  access: boolean;
  /** The drive is used for nothing else. */
  only: boolean;
}

/** Why no household can be made there, in words. Null when one can be. */
export function problemWith(place: HouseholdPlace, wantsDrive: boolean): string | null {
  if (wantsDrive && place.driveId === null) return t('folderInMyDrive');
  switch (place.problem) {
    case 'household':
      return t('folderIsHousehold');
    case 'read-only':
      return t('folderReadOnly');
    case 'trashed':
      return t('folderTrashed');
    case null:
      return null;
  }
}

/** What has to be confirmed before a household is made there. */
export function asksFor({ driveId, others }: HouseholdPlace): Agreed {
  return { access: others === null || others.length > 0, only: driveId !== null };
}

export function KeepWhere(p: {
  inDrive: boolean;
  disabled: boolean;
  onChange: (inDrive: boolean) => void;
}): VNode {
  const option = (inDrive: boolean, label: string, help: string) => (
    <label class={styles.option}>
      <input
        type="radio"
        name="where"
        checked={p.inDrive === inDrive}
        disabled={p.disabled}
        onChange={() => p.onChange(inDrive)}
      />
      <strong>{label}</strong>
      <span class={styles.muted}>{help}</span>
    </label>
  );
  return (
    <fieldset class={styles.options}>
      <legend>{t('where')}</legend>
      {option(false, t('whereMine'), t('whereMineHelp'))}
      {option(true, t('whereDrive'), t('whereDriveHelp'))}
    </fieldset>
  );
}

export function DriveSteps(p: {
  canMake: boolean;
  /** What was chosen last. */
  place: HouseholdPlace | null;
  busy: boolean;
  disabled: boolean;
  onPick: () => void;
}): VNode {
  const { place } = p;
  return (
    <ol class={styles.steps}>
      {p.canMake && (
        <li>
          <h2>{t('stepDrive')}</h2>
          <p>{t('stepDriveHelp')}</p>
          <a class={buttonClass()} href={SHARED_DRIVES} target="_blank" rel="noreferrer">
            <Icon name="external" />
            {t('openSharedDrives')}
          </a>
        </li>
      )}
      <li>
        <h2>{t('stepFolder')}</h2>
        <p>{p.canMake ? t('stepFolderHelp') : t('stepFolderJoined')}</p>
        {place && (
          <p class={styles.folder}>
            <Icon name="folder" />
            <strong>{place.name}</strong>
          </p>
        )}
        <Button icon="folder" busy={p.busy} disabled={p.disabled} onClick={p.onPick}>
          {place ? t('otherFolder') : t('chooseFolder')}
        </Button>
      </li>
    </ol>
  );
}

function Person(p: { permission: Permission }): VNode {
  const { displayName, emailAddress = '', type } = p.permission;
  const name = displayName ?? emailAddress;
  const label =
    type === 'anyone'
      ? t('accessAnyone')
      : type === 'domain'
        ? t('accessDomain', { name })
        : type === 'group'
          ? t('accessGroup', { name })
          : name;
  return (
    <li class={styles.person}>
      {type === 'user' ? (
        <Avatar name={name} />
      ) : (
        <span class={styles.several}>
          <Icon name="people" />
        </span>
      )}
      <span class={styles.who}>
        <span>{label}</span>
        {emailAddress && emailAddress !== name && <span class={styles.muted}>{emailAddress}</span>}
      </span>
      {onlyReads(p.permission) && <Badge tone="warn">{t('accessReads')}</Badge>}
    </li>
  );
}

function AccessList({ place }: { place: HouseholdPlace }): VNode {
  const { driveId, others } = place;
  if (others === null) return <p>{t('accessUnknown')}</p>;
  if (others.length === 0) return <p>{t('accessNobody')}</p>;
  const isDrive = driveId !== null;
  return (
    <>
      <p>{isDrive ? t('accessDrive') : t('accessFolder')}</p>
      <ul class={styles.people}>
        {others.map((permission) => (
          <Person key={permission.id} permission={permission} />
        ))}
      </ul>
      {others.some(onlyReads) && <p class={styles.muted}>{t('accessReadsHelp')}</p>}
      {others.some(({ type }) => type !== 'user') && (
        <p class={styles.muted}>{t('accessSeveral')}</p>
      )}
    </>
  );
}

/** Who can read what is made there, and the consent to it. */
export function Access(p: {
  place: HouseholdPlace;
  agreed: Agreed;
  disabled: boolean;
  onAgree: (agreed: Agreed) => void;
}): VNode {
  const { agreed, disabled, place } = p;
  const asks = asksFor(place);
  return (
    <section class={styles.access} aria-labelledby="access-title">
      <h2 id="access-title">{t('accessTitle')}</h2>
      <AccessList place={place} />
      {asks.access && (
        <Checkbox
          label={t('agreeAccess')}
          checked={agreed.access}
          disabled={disabled}
          onChange={(access) => p.onAgree({ ...agreed, access })}
        />
      )}
      {asks.only && (
        <Checkbox
          label={t('agreeOnly')}
          help={t('agreeOnlyHelp')}
          checked={agreed.only}
          disabled={disabled}
          onChange={(only) => p.onAgree({ ...agreed, only })}
        />
      )}
    </section>
  );
}

export function Looking(): VNode {
  return <Spinner label={t('lookingAtFolder')} />;
}

export function Problem(p: { children: ComponentChildren; action?: ComponentChildren }): VNode {
  return (
    <Banner tone="danger" action={p.action}>
      {p.children}
    </Banner>
  );
}
