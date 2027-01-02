// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The commands a shortcut can run, as Settings › Shortcuts lists them: their
// group, their name and the keys they start with on the Mac and elsewhere
// (none for most: the user gives them some). What the user changed is kept
// apart (src/main/shortcuts-store.ts): a command's id with its keys, or null
// for none. What each one does: src/renderer/app/shortcuts, and for a new
// untitled file, which every window hears, src/main/app/untitled-window.ts.
import { isKeys, showKeys, usedByTerminal } from './agents-actions-keys';

const GROUPS = ['New', 'Session', 'Project', 'Project tabs', 'App'] as const;
type ShortcutGroup = (typeof GROUPS)[number];

interface ShortcutCommand {
  id: string;
  group: ShortcutGroup;
  label: string;
  /** More than the label says, when it does not say it all. */
  help?: string;
  mac: string | null;
  other: string | null;
}

/** A command that starts with Cmd (Ctrl off the Mac), Shift and `code`. */
const both = (code: string): Pick<ShortcutCommand, 'mac' | 'other'> => ({ mac: `Cmd+Shift+${code}`, other: `Ctrl+Shift+${code}` });
const none = { mac: null, other: null };

const list = <const T extends readonly ShortcutCommand[]>(commands: T): T => commands;

const COMMANDS = list([
  { id: 'new-untitled-file', group: 'New', label: 'New untitled file', help: 'An empty file in a window of its own, saved only when you say so and where you choose.', ...both('KeyN') },
  { id: 'new', group: 'New', label: 'New, for where you are', help: 'A session like the one you are in; in a project, its usual session, or a file, a phase or a todo on those tabs; in the list of projects, a project.', mac: 'Cmd+KeyN', other: null },
  { id: 'new-menu', group: 'New', label: 'New menu', help: 'The + menu of the project or folder you are in. Choose with the arrows and Enter.', ...both('KeyJ') },
  { id: 'new-project', group: 'New', label: 'New project', ...none },
  { id: 'new-claude-session', group: 'New', label: 'New Claude session', ...none },
  { id: 'new-codex-session', group: 'New', label: 'New Codex session', ...none },
  { id: 'new-opencode-session', group: 'New', label: 'New OpenCode session', ...none },
  { id: 'new-terminal', group: 'New', label: 'New terminal', help: "In the folder the project's sessions start in, or the session's when it is in no project.", ...none },

  { id: 'session-overview', group: 'Session', label: 'Session Overview', ...both('KeyG') },
  { id: 'previous-session', group: 'Session', label: 'Previous session', ...both('BracketLeft') },
  { id: 'next-session', group: 'Session', label: 'Next session', ...both('BracketRight') },
  { id: 'chat-terminal', group: 'Session', label: 'Switch Chat and Terminal', help: "In a project's Sessions tab: from the Chat of the session in front to its terminal, and back.", ...none },
  { id: 'previous-prompt', group: 'Session', label: 'Previous prompt', help: 'In the Chat: to your request before what is in view.', ...both('Comma') },
  { id: 'next-prompt', group: 'Session', label: 'Next prompt', help: 'In the Chat: to your request after what is in view.', ...both('Period') },
  { id: 'commands', group: 'Session', label: 'Commands', ...both('KeyK') },
  { id: 'ask-agent', group: 'Session', label: 'Ask an agent', help: 'About the selected text, or about where you are: an agent answers in a session of its own.', ...none },
  { id: 'improve-prompt', group: 'Session', label: 'Improve prompt', ...both('KeyB') },
  { id: 'split-right', group: 'Session', label: 'Split right', ...none },
  { id: 'split-down', group: 'Session', label: 'Split down', ...none },
  { id: 'close-pane', group: 'Session', label: 'Close pane', help: 'The session in front leaves the split and keeps running, as Remove from split does.', ...none },
  { id: 'fork', group: 'Session', label: 'Fork session', ...none },
  { id: 'session-window', group: 'Session', label: 'Open session in new window', ...none },
  { id: 'stop', group: 'Session', label: 'Stop session', help: 'Asks first.', ...none },
  { id: 'rename', group: 'Session', label: 'Rename session', ...none },
  { id: 'star', group: 'Session', label: 'Pin or unpin session', ...none },
  { id: 'archive', group: 'Session', label: 'Archive or unarchive session', ...none },
  { id: 'unread', group: 'Session', label: 'Mark session as unread', ...none },
  { id: 'messages', group: 'Session', label: 'View messages', ...none },

  { id: 'new-track', group: 'Project', label: 'New track', ...none },
  { id: 'new-schedule', group: 'Project', label: 'New scheduled task', ...none },
  { id: 'new-squad', group: 'Project', label: 'New squad', ...none },
  { id: 'project-note', group: 'Project', label: 'Project note', ...none },
  { id: 'edit-overview', group: 'Project', label: 'Edit overview', help: "Add, move and resize the widgets of the project's Overview.", ...none },

  { id: 'project-overview', group: 'Project tabs', label: 'Project Overview', ...none },
  { id: 'project-sessions', group: 'Project tabs', label: 'Project Sessions', ...none },
  { id: 'project-workboard', group: 'Project tabs', label: 'Project Workboard', ...none },
  { id: 'project-plan', group: 'Project tabs', label: 'Project Plan', ...none },
  { id: 'project-todos', group: 'Project tabs', label: 'Project Todos', ...none },
  { id: 'project-files', group: 'Project tabs', label: 'Project Files', ...none },
  { id: 'project-git', group: 'Project tabs', label: 'Project Git', ...none },

  { id: 'command-palette', group: 'App', label: 'Command palette', help: 'Every command for where you are, and without the > in front the files of the project.', ...both('KeyP') },
  { id: 'voice', group: 'App', label: 'Voice', help: 'A box to type or say what to do, in Italian or in English: open a session, go to a project, a file or the plan.', ...both('KeyY') },
  { id: 'dictate', group: 'App', label: 'Dictate', help: 'Hold the keys while you speak: the words are written where the cursor is, in a terminal and in a Chat too. They are never sent, and never a command. It needs an engine, from Settings › Voice.', ...both('KeyD') },
  { id: 'toggle-sidebar', group: 'App', label: 'Show or hide the sidebar', ...none },
  { id: 'detach-sidebar', group: 'App', label: 'Detach or attach the sidebar', ...none },
  { id: 'tab-sessions', group: 'App', label: 'Go to All sessions', ...none },
  { id: 'tab-projects', group: 'App', label: 'Go to Projects', ...none },
  { id: 'tab-agents', group: 'App', label: 'Go to Agents', ...none },
  { id: 'new-agent', group: 'App', label: 'New agent', help: 'Opens the Agents tab with the menu of what a new agent starts from.', ...none },
  { id: 'tab-plans', group: 'App', label: 'Go to Plans', ...none },
  { id: 'tab-files', group: 'App', label: 'Go to Files', ...none },
  { id: 'tab-stats', group: 'App', label: 'Go to Stats', ...none },
  { id: 'search', group: 'App', label: 'Search the sidebar', ...none },
  { id: 'notifications', group: 'App', label: 'Notifications', ...none },
  { id: 'task-manager', group: 'App', label: 'Task Manager', ...none },
  { id: 'settings', group: 'App', label: 'Settings', ...none },
  { id: 'back', group: 'App', label: 'Back to the previous screen', ...none },
]);

type CommandId = (typeof COMMANDS)[number]['id'];

/** What the user changed: a command's keys, or null for none. */
type ShortcutChanges = Partial<Record<CommandId, string | null>>;

const FIRST = new Map<string, ShortcutCommand>(COMMANDS.map((command) => [command.id, command]));

const isCommandId = (value: unknown): value is CommandId => typeof value === 'string' && FIRST.has(value);

/** The keys a command starts with on this system. */
function firstKeys(id: CommandId, mac: boolean): string | null {
  const command = FIRST.get(id);
  return (mac ? command?.mac : command?.other) ?? null;
}

/** The keys a command has now: the user's choice, else its first ones unless the user gave those to another command. */
function keysFor(id: CommandId, changes: ShortcutChanges, mac: boolean): string | null {
  const changed = changes[id];
  if (changed !== undefined) return changed;
  const first = firstKeys(id, mac);
  return first && Object.values(changes).includes(first) ? null : first;
}

/** Every combination in use, with its command. */
function bindingsFor(changes: ShortcutChanges, mac: boolean): Map<string, CommandId> {
  const bindings = new Map<string, CommandId>();
  for (const { id } of COMMANDS) {
    const keys = keysFor(id, changes, mac);
    if (keys) bindings.set(keys, id);
  }
  return bindings;
}

/** The command that has these keys now, or null. */
function holderOf(keys: string, changes: ShortcutChanges, mac: boolean): CommandId | null {
  return bindingsFor(changes, mac).get(keys) ?? null;
}

/** What is asked before a command takes these keys: a terminal's program would no longer get them, or `holder` has them now. Empty when nothing is. */
function takingKeys(keys: string, holder: CommandId | null, mac: boolean): string {
  const shown = showKeys(keys, mac);
  const other = COMMANDS.find(({ id }) => id === holder);
  return [usedByTerminal(keys) ? `In a terminal ${shown} goes to the program: Claude Code, Codex, OpenCode or the shell would no longer get it.` : '', other ? `${shown} is the shortcut of “${other.label}”.` : ''].filter(Boolean).join(' ');
}

/** The saved changes as they should be: known commands, with real keys or none. */
function readChanges(saved: unknown): ShortcutChanges {
  if (!saved || typeof saved !== 'object') return {};
  return Object.fromEntries(Object.entries<unknown>({ ...saved }).filter(([id, keys]) => isCommandId(id) && (keys === null || isKeys(keys))));
}

export type { ShortcutGroup, ShortcutCommand, CommandId, ShortcutChanges };

export { GROUPS, COMMANDS, isCommandId, firstKeys, keysFor, bindingsFor, holderOf, takingKeys, readChanges };
