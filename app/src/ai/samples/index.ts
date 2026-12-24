import type { FieldValue } from '@deedbox/registry/fields.ts';

/** A document of nobody, and what a careful reader finds in it. */
export interface Sample {
  id: string;
  type: string;
  documentType: string;
  /** The five guesses that a model gets with it. */
  candidates: string[];
  pages: string[];
  fields: Record<string, FieldValue>;
}

const files = import.meta.glob<Omit<Sample, 'id'>>('./*.json', { eager: true, import: 'default' });

export const samples: Sample[] = Object.entries(files).map(([path, sample]) => ({
  id: path.replace(/^\.\/|\.json$/g, ''),
  ...sample,
}));
