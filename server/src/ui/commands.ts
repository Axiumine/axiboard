// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The commands of the interface that have a name, and their keys after the prefix. The palette, the keys the status
// line shows after the prefix and "Keys and shortcuts…" read this list; what a command does is offered by whoever can do
// it now (command-registry.ts). An id is the desktop's (shared/src/agents-actions-commands.ts) where the command is the
// same. A new command is one line here, and its offer where it applies; the user can then give it a key.
import { keyLabel, type Hint } from './key-store';
import { preference } from './preferences';

/** What must be in front for a command to be offered. */
export type Where = 'everywhere' | 'session';

export interface CommandName {
  readonly id: string;
  readonly title: string;
  readonly where: Where;
  /** The key after the prefix it starts with; most have none until the user gives one. */
  readonly key?: string;
  /** One or two words for the status line, where the title is too long for it. */
  readonly hint?: string;
}

const NAMES = [
  { id: 'command-palette', title: 'Command palette', where: 'everywhere', key: 'space', hint: 'palette' },
  { id: 'focus', title: 'Side bar or view', where: 'everywhere', key: 'f', hint: 'side bar' },
  { id: 'next-tab', title: 'Next tab', where: 'everywhere', key: 'n', hint: 'tab' },
  { id: 'previous-tab', title: 'Previous tab', where: 'everywhere', key: 'p', hint: 'tab' },
  { id: 'zoom', title: 'Zoom the view', where: 'everywhere', key: 'z', hint: 'zoom' },
  { id: 'back', title: 'Back to the previous screen', where: 'everywhere', key: 'b', hint: 'back' },
  { id: 'quit', title: 'Quit', where: 'everywhere', key: 'q', hint: 'quit' },
  { id: 'quit-stop-all', title: 'Quit and Stop All Sessions…', where: 'everywhere' },
  { id: 'session-menu', title: 'Session actions…', where: 'session', key: 'm', hint: 'session' },
  { id: 'previous-session', title: 'Previous session', where: 'everywhere', key: 'k', hint: 'other session' },
  { id: 'next-session', title: 'Next session', where: 'everywhere', key: 'j', hint: 'other session' },
  { id: 'toggle-sidebar', title: 'Show or hide the side bar', where: 'everywhere', key: 't', hint: 'hide side bar' },
  { id: 'narrower-sidebar', title: 'Narrower side bar', where: 'everywhere', key: '-', hint: 'side width' },
  { id: 'wider-sidebar', title: 'Wider side bar', where: 'everywhere', key: '=', hint: 'side width' },
  { id: 'shortcuts', title: 'Keys and shortcuts…', where: 'everywhere', key: 'h', hint: 'keys' },
  { id: 'view-keys', title: 'Keys of this view…', where: 'everywhere', key: '?', hint: 'view keys' },
  { id: 'reload', title: 'Read projects and sessions again', where: 'everywhere' },
  { id: 'answer-question', title: "Answer Axiboard's question", where: 'everywhere', key: '.', hint: 'answer' },
  { id: 'answer-window', title: 'Answer the window that asks to come in', where: 'everywhere', key: ';', hint: 'window' },
  { id: 'limit-reached', title: 'Limit reached, and what waits…', where: 'session', key: 'l', hint: 'limit' },
  { id: 'got-it', title: 'Got it: back from Later', where: 'session', key: ',', hint: 'got it' },
  { id: 'prefix', title: 'Change the prefix key', where: 'everywhere' },
  { id: 'new', title: 'New session like this one', where: 'session', key: 'd', hint: 'new like this' },
  { id: 'resume', title: 'Resume session', where: 'session' },
  { id: 'resume-options', title: 'Resume session with options', where: 'session' },
  { id: 'fork', title: 'Fork session', where: 'session' },
  { id: 'rename', title: 'Rename session', where: 'session' },
  { id: 'star', title: 'Pin or unpin session', where: 'session' },
  { id: 'move', title: 'Move session to project', where: 'session' },
  { id: 'unread', title: 'Mark session as read or unread', where: 'session' },
  { id: 'later', title: 'Set session aside until later', where: 'session' },
  { id: 'bring-back', title: 'Bring the session back from Later', where: 'session' },
  { id: 'commands', title: 'Commands of the session', where: 'session' },
  { id: 'continue', title: 'Continue session in another', where: 'session' },
  { id: 'ask-agent', title: 'Ask an agent', where: 'session' },
  { id: 'changes', title: 'Changes the session made', where: 'session' },
  { id: 'link-pull-request', title: 'Link pull request', where: 'session' },
  { id: 'attach', title: 'Attach a file to the session', where: 'session' },
  { id: 'restart', title: 'Restart session', where: 'session' },
  { id: 'stop', title: 'Stop session', where: 'session' },
  { id: 'archive', title: 'Archive or unarchive session', where: 'session' },
  { id: 'split-right', title: 'Split right', where: 'session', key: 'v', hint: 'split' },
  { id: 'split-down', title: 'Split down', where: 'session', key: 's', hint: 'split' },
  { id: 'add-to-split', title: 'Add to split…', where: 'session', key: 'a', hint: 'add to split' },
  { id: 'even-panes', title: 'Even sizes of the panes', where: 'session', key: 'e', hint: 'even' },
  { id: 'close-pane', title: 'Close pane', where: 'session', key: 'x', hint: 'close pane' },
  { id: 'maximize-pane', title: 'Maximize the pane, or back', where: 'session', key: 'o', hint: 'maximize' },
  { id: 'focus-pane-left', title: 'Go to the pane left', where: 'session', key: 'ctrl+left', hint: 'pane' },
  { id: 'focus-pane-right', title: 'Go to the pane right', where: 'session', key: 'ctrl+right', hint: 'pane' },
  { id: 'focus-pane-up', title: 'Go to the pane up', where: 'session', key: 'ctrl+up', hint: 'pane' },
  { id: 'focus-pane-down', title: 'Go to the pane down', where: 'session', key: 'ctrl+down', hint: 'pane' },
  { id: 'resize-pane-left', title: "Move the pane's border left", where: 'session', key: 'alt+left', hint: 'resize' },
  { id: 'resize-pane-right', title: "Move the pane's border right", where: 'session', key: 'alt+right', hint: 'resize' },
  { id: 'resize-pane-up', title: "Move the pane's border up", where: 'session', key: 'alt+up', hint: 'resize' },
  { id: 'resize-pane-down', title: "Move the pane's border down", where: 'session', key: 'alt+down', hint: 'resize' },
  { id: 'terminal-find', title: 'Find in terminal', where: 'session', key: '/', hint: 'find' },
  { id: 'terminal-links', title: 'Links on screen…', where: 'session', key: 'u', hint: 'links' },
  { id: 'terminal-panel', title: 'Changes and files beside the terminal', where: 'session', key: 'i', hint: 'panel' },
  { id: 'terminal-panel-close', title: 'Close the panel beside the terminal', where: 'session' },
  { id: 'terminal-panel-wider', title: 'Wider panel beside the terminal', where: 'session' },
  { id: 'terminal-panel-narrower', title: 'Narrower panel beside the terminal', where: 'session' },
  { id: 'scroll-line-up', title: 'Scroll up a line', where: 'session', key: 'up', hint: 'scroll' },
  { id: 'scroll-line-down', title: 'Scroll down a line', where: 'session', key: 'down', hint: 'scroll' },
  { id: 'scroll-page-up', title: 'Scroll up a page', where: 'session', key: '[', hint: 'scroll' },
  { id: 'scroll-page-down', title: 'Scroll down a page', where: 'session', key: ']', hint: 'scroll' },
  { id: 'scroll-top', title: 'Scroll to the top', where: 'session', key: 'home', hint: 'scroll' },
  { id: 'scroll-bottom', title: 'Scroll to the bottom', where: 'session', key: 'end', hint: 'scroll' },
  { id: 'session-overview', title: 'Session Overview, or the session in front', where: 'everywhere', key: 'g', hint: 'overview' },
  { id: 'cards-new', title: 'New session from the cards…', where: 'everywhere', key: 'c', hint: 'new' },
  { id: 'cards-view', title: 'Filter & view of the cards…', where: 'everywhere', key: 'w', hint: 'view' },
  { id: 'cards-previous-page', title: 'Previous page of the cards', where: 'everywhere', key: 'pageup', hint: 'page' },
  { id: 'cards-next-page', title: 'Next page of the cards', where: 'everywhere', key: 'pagedown', hint: 'page' },
] as const satisfies readonly CommandName[];

export type CommandId = (typeof NAMES)[number]['id'];

export const COMMANDS: readonly CommandName[] = NAMES;

/** The command of an agent's action: it is in no list above, and has a key only when the user gives it one. */
export const actionCommand = (actionId: string): string => `agent-action:${actionId}`;

export const isActionCommand = (id: string): boolean => id.startsWith(actionCommand(''));

export const titleOf = (id: string): string => COMMANDS.find((command) => command.id === id)?.title ?? (isActionCommand(id) ? 'an action of an agent' : id);

/** What the user changed: a command's key after the prefix, or null for none. */
export type Shortcuts = Readonly<Record<string, string | null>>;

const isKey = (entry: [string, unknown]): entry is [string, string | null] => entry[1] === null || typeof entry[1] === 'string';

export const SHORTCUTS = preference<Shortcuts>('shortcuts', {}, (stored) => (typeof stored === 'object' && stored !== null ? Object.fromEntries(Object.entries<unknown>({ ...stored }).filter(isKey)) : undefined));

const FIRST: ReadonlyMap<string, string | null> = new Map(COMMANDS.map(({ id, key }) => [id, key ?? null]));

/** The key a command has now: the user's choice, else its first one unless the user gave that to another. */
export function keyOf(id: string, changes: Shortcuts): string | null {
  const changed = changes[id];
  if (changed !== undefined) return changed;
  const first = FIRST.get(id) ?? null;
  return first !== null && Object.values(changes).includes(first) ? null : first;
}

/** Keys after the prefix that are a second way to a command of the shell. */
const ALSO: ReadonlyMap<string, CommandId> = new Map([
  ['return', 'command-palette'],
  ['tab', 'focus'],
  ['right', 'next-tab'],
  ['left', 'previous-tab'],
]);

/** The command on a key after the prefix, or null. */
export const holderOf = (key: string, changes: Shortcuts): string | null => ALSO.get(key) ?? COMMANDS.find((command) => keyOf(command.id, changes) === key)?.id ?? Object.keys(changes).find((id) => isActionCommand(id) && changes[id] === key) ?? null;

/** They go to the tab at that place. */
const DIGITS: readonly string[] = ['1', '2', '3', '4', '5', '6', '7', '8', '9'];

/** What has a key that a command cannot take, or null. The prefix pressed twice is the palette. */
function conflictOf(key: string, id: string, changes: Shortcuts, prefixKey: string): string | null {
  if (key === 'escape') return 'Cancel';
  if (DIGITS.includes(key)) return 'Go to tab';
  const holder = key === prefixKey ? 'command-palette' : holderOf(key, changes);
  return holder === null || holder === id ? null : titleOf(holder);
}

export type Changed = { readonly changes: Shortcuts } | { readonly taken: string };

/** The changes with the command on this key, or on none; or the name of what has the key already. */
export function withShortcut(changes: Shortcuts, { id, key }: { id: string; key: string | null }, prefixKey: string): Changed {
  const taken = key === null ? null : conflictOf(key, id, changes, prefixKey);
  return taken === null ? { changes: { ...changes, [id]: key } } : { taken };
}

/** Keys that most terminals send as another one, which cannot be told from it. */
const SENT_AS: ReadonlyMap<string, string> = new Map([
  ['ctrl+h', 'backspace'],
  ['ctrl+i', 'tab'],
  ['ctrl+j', 'enter'],
  ['ctrl+m', 'enter'],
  ['ctrl+[', 'escape'],
  ['alt+[', 'the start of an escape sequence'],
]);

/** Why a key can be no shortcut and no prefix, or null. */
export function sameAs(key: string): string | null {
  const other = SENT_AS.get(key);
  return other === undefined ? null : `Most terminals cannot tell ${keyLabel(key)} from ${other}`;
}

const MODIFIERS = ['ctrl', 'alt', 'shift'];
const NAMED = /^(?:space|return|tab|escape|backspace|delete|up|down|left|right|home|end|pageup|pagedown|f\d{1,2})$/;

/** What a text names as a key, written as a pressed one is (keyName); null for any other. */
export function asKey(text: string): string | null {
  const parts = text.trim().toLowerCase().split('+');
  const name = String(parts.pop());
  const held = MODIFIERS.filter((modifier) => parts.includes(modifier));
  const known = held.length === parts.length && (Array.from(name).length === 1 || NAMED.test(name));
  return known ? [...held, name].join('+') : null;
}

/** What the status line says after the prefix: the offered commands that have a key, in the order of the list. */
export function prefixHints(offered: ReadonlySet<string>, changes: Shortcuts): Hint[] {
  const byLabel = new Map<string, string[]>();
  for (const { id, title, hint = title } of COMMANDS) {
    const key = offered.has(id) ? keyOf(id, changes) : null;
    if (key !== null) byLabel.set(hint, [...(byLabel.get(hint) ?? []), keyLabel(key)]);
  }
  const hints = [...byLabel].map(([label, keys]) => ({ keys: keys.join('/'), label }));
  // The digits are no command: they go by the tabs' places.
  hints.splice(hints.findIndex(({ label }) => label === 'tab') + 1, 0, { keys: '1-9', label: 'go to tab' });
  return [...hints, { keys: 'esc', label: 'cancel' }];
}
