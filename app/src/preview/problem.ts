/** `unavailable`: something that Deedbox needs could not be loaded. Trying again may help. */
export type DocumentProblem = 'password' | 'broken' | 'unavailable';

/** Why a document cannot be shown or read. */
export class DocumentError extends Error {
  override name = 'DocumentError';
  problem: DocumentProblem;

  constructor(problem: DocumentProblem) {
    super(problem);
    this.problem = problem;
  }
}
