// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the main process may ask a window to do for the user when no key was
// pressed (src/main/app/app-commands.ts): some of the commands of Settings ›
// Shortcuts, and the places the command palette goes to. The list says what is
// allowed, so a command that is added is not, until someone puts it there.
import type { CommandId } from './commands';

/**
 * The commands that open something, go somewhere, show something or change the
 * view. None of them starts, resumes or makes anything, wherever the user is: a
 * command that was misheard costs a look. One that opens a form or a menu is
 * here too: nothing is made or changed until the user fills it in or chooses.
 */
const HARMLESS = [
  'new-untitled-file',
  'new-menu',
  'new-project',
  'session-overview',
  'previous-session',
  'next-session',
  'chat-terminal',
  'previous-prompt',
  'next-prompt',
  'commands',
  'ask-agent',
  'improve-prompt',
  'session-window',
  'rename',
  'messages',
  'new-track',
  'new-schedule',
  'new-squad',
  'edit-overview',
  'project-overview',
  'project-sessions',
  'project-workboard',
  'project-plan',
  'project-todos',
  'project-files',
  'project-git',
  'command-palette',
  'voice',
  'toggle-sidebar',
  'detach-sidebar',
  'tab-sessions',
  'tab-projects',
  'tab-agents',
  'new-agent',
  'tab-plans',
  'tab-files',
  'tab-stats',
  'search',
  'notifications',
  'task-manager',
  'settings',
  'back',
] as const satisfies readonly CommandId[];

const STARTS = 'It starts a session, and makes a worktree with its branch where the folder is set to.';

/** Every other command, and why it is not in the list. A command that is in neither does not compile. */
const LEFT_OUT: Record<Exclude<CommandId, (typeof HARMLESS)[number]>, string> = {
  new: 'It starts a session, or makes a file, a phase or a todo.',
  'new-claude-session': STARTS,
  'new-codex-session': STARTS,
  'new-opencode-session': STARTS,
  'new-terminal': 'It starts a terminal.',
  'split-right': 'It starts a session beside the one in front.',
  'split-down': 'It starts a session below the one in front.',
  'project-note': 'It makes the note of a project that has none.',
  'close-pane': 'It closes a pane.',
  fork: 'It starts a session with a copy of a conversation.',
  stop: 'It stops a session.',
  star: 'It changes a session: pinned, or not.',
  archive: 'It puts a session away, or brings it back.',
  unread: 'It changes what counts as read.',
  dictate: 'It opens the microphone, and writes what it hears.',
};

/** The commands that only the main window has, whichever window the user is in. */
const OF_MAIN_WINDOW = new Set<CommandId>(['new-project', 'session-overview', 'toggle-sidebar', 'detach-sidebar', 'tab-sessions', 'tab-projects', 'tab-agents', 'new-agent', 'tab-plans', 'tab-files', 'tab-stats', 'search', 'notifications', 'task-manager', 'settings']);

/** The pages of Settings by the ids of their tabs, with their names. */
export const SETTINGS_PAGES = {
  application: 'Application',
  claude: 'Claude Code',
  notifications: 'Notifications',
  features: 'Features',
  agents: 'CLIs',
  squads: 'Agents & Squads',
  voice: 'Voice',
  editor: 'Editor',
  knowledge: 'Node Knowledge',
  improver: 'Prompt improver',
  installers: 'Installers',
  shortcuts: 'Shortcuts',
} as const;
export type SettingsPage = keyof typeof SETTINGS_PAGES;

/** The tabs of a project's page. */
export const PROJECT_TABS = ['overview', 'session', 'workboard', 'plan', 'todos', 'files', 'git', 'hg', 'queue', 'factory', 'activity', 'knowledge', 'env', 'settings'] as const;
export type ProjectTab = (typeof PROJECT_TABS)[number];

export type AppCommand =
  | { kind: 'command'; id: CommandId }
  | { kind: 'project'; projectId: string; tab?: ProjectTab }
  /** A tab of the project the user is in. */
  | { kind: 'tab'; tab: ProjectTab }
  | { kind: 'session'; sessionId: string }
  /** A file of one of the project's folders, in the editor of its Files tab. `path` is from the folder, with '/'. */
  | { kind: 'file'; projectId: string; folder: string; path: string }
  | { kind: 'settings'; page?: SettingsPage };

/** A command as a window is asked for it: after `until` (Date.now()) it is not begun any more, as it would be done once it was said not to be. */
export type AskedAppCommand = AppCommand & { until: number };

/** What the window answers: false when nothing was done, 'in-sidebar' when it was done in the sidebar that has a window of its own. */
export type AppCommandDone = boolean | 'in-sidebar';

const UNKNOWN = 'There is no such command or place.';
const harmless = new Set<string>(HARMLESS);
const leftOut = new Map<string, string>(Object.entries(LEFT_OUT));
const pages = new Set<string>(Object.keys(SETTINGS_PAGES));
const tabs = new Set<string>(PROJECT_TABS);

const known = (names: ReadonlySet<string>, name: string | undefined): string | null => (name === undefined || names.has(name) ? null : UNKNOWN);

/** Why the app does not do it, or null when it may. */
export function whyRefused(asked: AppCommand): string | null {
  if (asked.kind === 'command') return harmless.has(asked.id) ? null : (leftOut.get(asked.id) ?? UNKNOWN);
  if (asked.kind === 'settings') return known(pages, asked.page);
  return asked.kind === 'session' || asked.kind === 'file' ? null : known(tabs, asked.tab);
}

/** Whether it is done in the main window, and not in the one the user is in. */
export const isOfMainWindow = (asked: AppCommand): boolean => (asked.kind === 'command' ? OF_MAIN_WINDOW.has(asked.id) : asked.kind !== 'tab');
