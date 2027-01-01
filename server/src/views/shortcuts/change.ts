// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Changing the keys of a command, with the desktop's rules and words: a key something has already is asked about, one
// that cannot be used says why. A key after the prefix stays on this terminal; one on its own is the desktop's, which the
// computer keeps for both.
import { COMMANDS as DESKTOP, firstKeys, holderOf as holderAlone, keysFor, type CommandId, type ShortcutChanges } from '@axiboard/shared/agents-actions-commands';
import { refusal, showKeys, usedByTerminal } from '@axiboard/shared/agents-actions-keys';
import { asKey, holderOf, isActionCommand, keyOf, sameAs, SHORTCUTS, titleOf, withShortcut } from '../../ui/commands';
import type { Dialogs } from '../../ui/contract';
import { desktopKeysOf } from '../../ui/desktop-keys';
import { keyLabel } from '../../ui/key-store';
import type { Preferences } from '../../ui/preferences';
import { PREFIX } from '../../ui/prefix';
import type { Link } from '../../link/link';
import { attempt } from '../attempt';
import { aloneOf, type CommandRow } from './rows';

export interface KeysDeps {
  readonly link: Link;
  readonly dialogs: Dialogs;
  readonly preferences: Preferences;
}

const askUseHere = (dialogs: Dialogs, text: string): Promise<boolean> => dialogs.confirm({ title: 'Use here?', text, yes: 'Use here' });

/** The key after the prefix, as it was pressed. */
export async function setAfterPrefix({ dialogs, preferences }: KeysDeps, row: CommandRow, pressed: string): Promise<void> {
  const prefixKey = preferences.get(PREFIX);
  const key = asKey(pressed);
  const refused = key === null ? `${pressed} is no key` : sameAs(key);
  if (key === null || refused !== null) {
    dialogs.notice(String(refused), 'error');
    return;
  }
  const changes = preferences.get(SHORTCUTS);
  const changed = withShortcut(changes, { id: row.key, key }, prefixKey);
  if ('changes' in changed) {
    preferences.set(SHORTCUTS, changed.changes);
    return;
  }
  const holder = holderOf(key, changes);
  // Escape, the digits, the prefix and the second ways of the shell are nobody's to take.
  if (holder === null || keyOf(holder, changes) !== key) {
    dialogs.notice(`${keyLabel(key)} is taken: ${changed.taken}`, 'error');
    return;
  }
  if (await askUseHere(dialogs, `${keyLabel(prefixKey)} ${keyLabel(key)} is the shortcut of “${titleOf(holder)}”.`)) preferences.set(SHORTCUTS, { ...preferences.get(SHORTCUTS), [holder]: null, [row.key]: key });
}

/** What to know before a desktop key is taken, as the desktop says it; '' when there is nothing. */
function questionFor(keys: string, holder: CommandId | null): string {
  const shown = showKeys(keys, false);
  const other = DESKTOP.find(({ id }) => id === holder);
  return [usedByTerminal(keys) ? `In a terminal ${shown} goes to the program: Claude Code, Codex, OpenCode or the shell would no longer get it.` : '', other ? `${shown} is the shortcut of “${other.label}”.` : ''].filter(Boolean).join(' ');
}

interface Saved {
  readonly id: CommandId;
  /** None for no key. */
  readonly keys: string | null;
  /** Taken from the command that has them. */
  readonly take: boolean;
}

async function save(deps: KeysDeps, asked: Saved): Promise<void> {
  const { link, dialogs } = deps;
  await attempt(dialogs, async () => {
    const saved = await link.computer('set-shortcut', asked.id, asked.keys, asked.take);
    if ('error' in saved) dialogs.notice(saved.error, 'error');
    else if ('usedBy' in saved && (await askUseHere(dialogs, questionFor(String(asked.keys), saved.usedBy)))) await save(deps, { ...asked, take: true });
  });
}

/** Why a pressed key cannot be a desktop one of `id`, or null. Its first one always can. */
function refused(pressed: string, id: CommandId, prefixKey: string): string | null {
  const keys = desktopKeysOf(pressed);
  if (keys === null) return 'This is not a combination of keys.';
  // The prefix is heard first: a command on it would never run.
  if (pressed === prefixKey) return `${keyLabel(prefixKey)} is the prefix key.`;
  const same = sameAs(pressed);
  if (same !== null) return same;
  return keys === firstKeys(id, false) ? null : refusal(keys, false);
}

/** The key the command runs on by itself, as it was pressed. */
export async function setAlone(deps: KeysDeps, { id, changes }: { id: CommandId; changes: ShortcutChanges }, pressed: string): Promise<void> {
  const why = refused(pressed, id, deps.preferences.get(PREFIX));
  if (why !== null) {
    deps.dialogs.notice(why, 'error');
    return;
  }
  const keys = String(desktopKeysOf(pressed));
  if (keys === keysFor(id, changes, false)) return;
  const question = questionFor(keys, holderAlone(keys, changes, false));
  if (question && !(await askUseHere(deps.dialogs, question))) return;
  await save(deps, { id, keys, take: question !== '' });
}

/** Takes away a key of the command: which one is asked where it has two. */
export async function removeKeys(deps: KeysDeps, row: CommandRow, changes: ShortcutChanges): Promise<void> {
  const { dialogs, preferences } = deps;
  const after = keyOf(row.key, preferences.get(SHORTCUTS));
  const alone = aloneOf(row, changes);
  const [first, second] = [...(after === null ? [] : [{ id: 'after', title: `After ${keyLabel(preferences.get(PREFIX))}: ${keyLabel(after)}` }]), ...(alone === null ? [] : [{ id: 'alone', title: `On its own: ${showKeys(alone, false)}` }])];
  if (!first) return;
  const picked = second ? await dialogs.pick({ title: `Remove a key of "${row.title}"`, choices: [first, second] }) : first.id;
  if (picked === 'after') preferences.set(SHORTCUTS, { ...preferences.get(SHORTCUTS), [row.key]: null });
  else if (picked === 'alone' && row.desktop) await save(deps, { id: row.desktop, keys: null, take: false });
}

const without = (preferences: Preferences, gone: (id: string) => boolean): void => preferences.set(SHORTCUTS, Object.fromEntries(Object.entries(preferences.get(SHORTCUTS)).filter(([id]) => !gone(id))));

/** The key after the prefix goes back to the first one; where another command got that one meanwhile, that is asked. */
async function resetAfterPrefix({ dialogs, preferences }: KeysDeps, row: CommandRow): Promise<void> {
  const own = (id: string): boolean => id === row.key;
  const first = keyOf(row.key, {});
  const holder = first === null ? null : holderOf(first, Object.fromEntries(Object.entries(preferences.get(SHORTCUTS)).filter(([id]) => !own(id))));
  if (first === null || holder === null || holder === row.key) {
    without(preferences, own);
    return;
  }
  if (!(await askUseHere(dialogs, `${keyLabel(preferences.get(PREFIX))} ${keyLabel(first)} is the shortcut of “${titleOf(holder)}”.`))) return;
  without(preferences, own);
  preferences.set(SHORTCUTS, { ...preferences.get(SHORTCUTS), [holder]: null });
}

/** Both keys of a command go back to the ones it started with, or to none. */
export async function resetKeys(deps: KeysDeps, row: CommandRow, changes: ShortcutChanges): Promise<void> {
  await resetAfterPrefix(deps, row);
  const { desktop } = row;
  if (desktop && keysFor(desktop, changes, false) !== firstKeys(desktop, false)) await save(deps, { id: desktop, keys: firstKeys(desktop, false), take: false });
}

/** Every command's, after a yes; the keys of the agents' actions stay, as on the desktop. */
export async function resetAll({ link, dialogs, preferences }: KeysDeps): Promise<void> {
  if (!(await dialogs.confirm({ title: 'Reset all shortcuts?', text: 'Every command goes back to the keys it started with, or to none.', yes: 'Reset all shortcuts', danger: true }))) return;
  without(preferences, (id) => !isActionCommand(id));
  await attempt(dialogs, () => link.computer('reset-shortcuts'));
}
