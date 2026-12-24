import type { OpenVault } from './open.ts';
import { readTags } from './tags.ts';

/** Whether this person can make a record in a category now. It reads signals. */
export function canAddTo(v: OpenVault, category: string): boolean {
  return (
    v.editable.value &&
    v.model
      .items('category')
      .some(
        ({ appProperties, capabilities }) =>
          readTags(appProperties)?.cat === category && capabilities.canAddChildren,
      )
  );
}
