import { CodeError } from '../../vault/fieldLockCode.ts';
import { LocksError } from '../../vault/fieldLockState.ts';
import type { Secret } from '../../vault/fieldLockKeys.ts';
import { explain } from '../../shell/attempt.ts';
import { t } from './strings.ts';

/** Why it did not work, in words. */
export function problemOf(error: unknown, secret: Secret, failed: string): string {
  if (error instanceof CodeError) {
    return t(error.problem === 'length' ? 'codeLength' : 'codeMistyped');
  }
  if (error instanceof LocksError) {
    if (error.problem === 'wrong') return t('code' in secret ? 'codeWrong' : 'passphraseWrong');
    return t(error.problem === 'damaged' ? 'damaged' : 'changedMeanwhile');
  }
  return explain(error, failed);
}
