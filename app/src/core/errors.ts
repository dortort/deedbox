export class AccountMismatch extends Error {
  override name = 'AccountMismatch';
}

export class NewerSchema extends Error {
  override name = 'NewerSchema';
}

export class LockedFields extends Error {
  override name = 'LockedFields';
}

export type SignInErrorKind = 'popup-blocked' | 'cancelled' | 'scope-missing' | 'failed';

export class SignInError extends Error {
  override name = 'SignInError';
  kind: SignInErrorKind;

  constructor(kind: SignInErrorKind, message: string = kind) {
    super(message);
    this.kind = kind;
  }
}
