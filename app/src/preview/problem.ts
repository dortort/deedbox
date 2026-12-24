/** `unavailable`: something that Deedbox needs could not be loaded. Trying again may help. */
export type DocumentProblem = 'password' | 'broken' | 'unavailable';

/** Why a document cannot be shown or read. */
export class DocumentError extends Error {
  override name = 'DocumentError';
  problem: DocumentProblem;

  /** `cause` is for the console only. */
  constructor(problem: DocumentProblem, cause?: unknown) {
    super(problem, { cause });
    this.problem = problem;
  }
}
