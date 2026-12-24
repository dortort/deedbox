import type { CommandDef } from '../../feature.ts';
import { features } from '../../features.ts';
import { words } from '../../search/words.ts';

/** Every word typed must begin a word of the command. */
export function commandsFor(
  query: string,
  commands: readonly CommandDef[] = features.flatMap((feature) => feature.commands ?? []),
): CommandDef[] {
  const typed = words(query);
  return commands.filter((command) => {
    if (!(command.when?.(query) ?? true)) return false;
    const own = words(`${command.title(query)} ${command.keywords ?? ''}`);
    return typed.every((word) => own.some((other) => other.startsWith(word)));
  });
}
