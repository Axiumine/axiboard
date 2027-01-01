// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The rows of Settings › Shortcuts: the prefix, then every command a key can run here, in the desktop's groups and words,
// then those only the terminal has. A command of the desktop's has two keys: one after the prefix, kept on this
// terminal, and the desktop's own, which the computer keeps.
import { COMMANDS as DESKTOP, GROUPS, isCommandId, keysFor, type CommandId, type ShortcutChanges } from '@axiboard/shared/agents-actions-commands';
import { showKeys } from '@axiboard/shared/agents-actions-keys';
import { COMMANDS, keyOf, type Shortcuts } from '../../ui/commands';
import { terminalKeyOf } from '../../ui/desktop-keys';
import { keyLabel } from '../../ui/key-store';

export interface CommandRow {
  readonly kind: 'command';
  readonly key: string;
  readonly title: string;
  /** Its id for the desktop's keys; null for one only the terminal has. */
  readonly desktop: CommandId | null;
}

export type Row = CommandRow | { readonly kind: 'head'; readonly key: string; readonly title: string } | { readonly kind: 'prefix'; readonly key: 'prefix-key'; readonly title: string };

/** The desktop's commands there is no use for here: each opens a window of its own, the microphone or a grid to drag. */
const LEFT_OUT: ReadonlySet<string> = new Set(['new-untitled-file', 'session-window', 'voice', 'dictate', 'detach-sidebar', 'edit-overview']);

/** The first row, where the cursor starts. */
export const PREFIX_ROW: Row = { kind: 'prefix', key: 'prefix-key', title: 'Prefix key' };

const head = (title: string): Row => ({ kind: 'head', key: `head:${title}`, title });

const command = (id: string, title: string): CommandRow => ({ kind: 'command', key: id, title, desktop: isCommandId(id) ? id : null });

export function shortcutRows(): Row[] {
  const desktop = GROUPS.flatMap((group) => [head(group), ...DESKTOP.filter((one) => one.group === group && !LEFT_OUT.has(one.id)).map(({ id, label }) => command(id, label))]);
  const own = COMMANDS.filter(({ id }) => !isCommandId(id)).map(({ id, title }) => command(id, title));
  return [PREFIX_ROW, ...desktop, head('Terminal'), ...own];
}

/** What a row's keys are read from. */
export interface Kept {
  readonly prefixKey: string;
  /** What the user changed of the keys after the prefix. */
  readonly after: Shortcuts;
  /** What the user changed of the desktop's keys. */
  readonly desktop: ShortcutChanges;
}

/** The desktop's key of a row, or null. */
export const aloneOf = (row: CommandRow, changes: ShortcutChanges): string | null => (row.desktop ? keysFor(row.desktop, changes, false) : null);

function aloneText(keys: string): string {
  const shown = showKeys(keys, false);
  return terminalKeyOf(keys) === null ? `${shown} (not in a terminal)` : shown;
}

export function keysText(row: CommandRow, { prefixKey, after, desktop }: Kept): string {
  const key = keyOf(row.key, after);
  const alone = aloneOf(row, desktop);
  const parts = [...(key === null ? [] : [`${keyLabel(prefixKey)} ${keyLabel(key)}`]), ...(alone === null ? [] : [aloneText(alone)])];
  return parts.join(' · ') || 'no key';
}
