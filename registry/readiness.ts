import rules from './readiness.json' with { type: 'json' };

export interface ReadinessQuestion {
  id: string;
  /** Can be answered with yes or no. */
  text: string;
}

export type ReadinessCondition =
  /** One record of any of these types. */
  | {
      kind: 'record';
      types: string[];
      /** It only counts with notes, a detail or a document in it. */
      written?: true;
    }
  /** One of the fields is filled in, on every record of these types. */
  | { kind: 'field'; types: string[]; fields: string[] }
  /** One document of any of these types, in any record. */
  | { kind: 'document'; documents: string[] }
  /** One document of any of these types, for every family member. */
  | { kind: 'person-document'; documents: string[] }
  /** A reminder that is still to come, on every record of these types. */
  | { kind: 'reminder'; types: string[] }
  /** The question was answered with yes. */
  | { kind: 'question'; question: string };

export interface ReadinessItem {
  id: string;
  label: string;
  why: string;
  points: number;
  /** A question. When its answer is no, the item does not apply. */
  unless?: string;
  condition: ReadinessCondition;
}

export interface ReadinessArea {
  id: string;
  label: string;
  icon: string;
  items: ReadinessItem[];
}

export interface Readiness {
  questions: ReadinessQuestion[];
  areas: ReadinessArea[];
}

export const PERSON = 'family.person';

export const readiness = rules as Readiness;
