/** The app asked for something the fake does not model, or that Google does not have. Fails the test. */
export class UnmodelledError extends Error {
  override name = 'UnmodelledError';
}

export interface ErrorDetail {
  domain?: string;
  location?: string;
  locationType?: string;
}

const STATUS: Record<number, string> = {
  400: 'INVALID_ARGUMENT',
  401: 'UNAUTHENTICATED',
  403: 'PERMISSION_DENIED',
  404: 'NOT_FOUND',
  409: 'ALREADY_EXISTS',
  413: 'REQUEST_TOO_LARGE',
};

/** An answer Google would give. */
export class ApiError extends Error {
  override name = 'ApiError';
  code: number;
  reason: string;
  detail: ErrorDetail;

  constructor(code: number, reason: string, message: string, detail: ErrorDetail = {}) {
    super(message);
    this.code = code;
    this.reason = reason;
    this.detail = detail;
  }

  response(): Response {
    const status = STATUS[this.code];
    return Response.json(
      {
        error: {
          code: this.code,
          message: this.message,
          errors: [
            { message: this.message, domain: 'global', reason: this.reason, ...this.detail },
          ],
          ...(status && { status }),
        },
      },
      { status: this.code },
    );
  }
}

export const invalid = (message: string, location?: string) =>
  new ApiError(400, 'invalid', message, location ? { location, locationType: 'parameter' } : {});
