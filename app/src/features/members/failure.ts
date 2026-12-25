import { isDenied } from '../../sharing/members/access.ts';
import { explainRefusal } from '../../sharing/permissions.ts';
import { explain } from '../../shell/attempt.ts';

export interface Failure {
  text: string;
  /** Google Drive itself may let them do what it does not let Deedbox do. */
  isDenied: boolean;
}

export function failureOf(error: unknown, failed: string): Failure {
  return { text: explainRefusal(error) ?? explain(error, failed), isDenied: isDenied(error) };
}
