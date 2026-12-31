// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the session views (the Overview's cards, the grid's cards, the split's panes) ask of the Commands
// palette and the prompt improver (R23g): their buttons, and whether a card shows them. Both islands make
// their functions when they mount in the main window; a window without them (or before they mount) has none,
// and each call then does nothing, as the `typeof name === 'function'` guards on the page globals did.
import { improverMain } from '../prompt-improver/PromptImproverMain';
import type { ImproverFunctions } from '../prompt-improver/PromptImproverMain';
import { commandsMain, currentCommandPalette } from './CommandPalette';
import type { CommandsFunctions } from './CommandPalette';
import type { Optional } from '../../../common/maybe';

/** The palette's and the improver's functions as this window may have made them: any of them may be missing. */
const commandsMade = (): Optional<CommandsFunctions> | null => commandsMain();
const improverMade = (): Optional<ImproverFunctions> | null => improverMain();

/** Whether the palette is open under `anchor` (its button: a second click closes it). */
export function commandPaletteOpenAt(anchor: Element): boolean {
  const palette = currentCommandPalette() as { anchor?: unknown } | null | undefined;
  return !!palette && palette.anchor === anchor;
}

export function closeCommandPalette(): void {
  commandsMade()?.closeCommandPalette?.();
}

export function openCommandPalette(options: { anchor: HTMLElement }): void {
  void commandsMade()?.openCommandPalette?.(options);
}

export function openPromptImprover(options: { anchor: HTMLElement }): void {
  improverMade()?.openPromptImprover?.(options);
}

/** The page's functions as a card asks them: it hands the session it has, which they read the CLI and type of. */
type AskedCommands = { sessionHasCommandCatalog?(session: unknown): boolean };
type AskedImprover = { sessionCanImprove?(session: unknown): boolean };

/** Whether the session has a command catalog (false where the palette is not made). */
export function sessionHasCommandCatalog(session: unknown): boolean {
  const commands: AskedCommands | null = commandsMain();
  return typeof commands?.sessionHasCommandCatalog === 'function' && commands.sessionHasCommandCatalog(session);
}

/** Whether this window has the prompt improver at all (a card draws its button only then). */
export function promptImproverMade(): boolean {
  return typeof improverMain()?.sessionCanImprove === 'function';
}

/** Whether the improver shows its button for the session now (its setting is on, a CLI it knows). */
export function sessionCanImprove(session: unknown): boolean {
  const improver: AskedImprover | null = improverMain();
  return typeof improver?.sessionCanImprove === 'function' && improver.sessionCanImprove(session);
}
