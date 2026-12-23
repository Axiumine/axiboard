// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The commands of the command palette (⇧⌘P, Ctrl+Shift+P; project-files/quick-open.tsx draws it): the ones of Settings › Shortcuts
// that can run where the user is, each with the keys it has now, the five used last first, and how well a typed text names them.
// What each runs is what its keys run: run.ts's, or for the keys other modules hear (the Overview, the order of the sessions,
// Commands, Improve prompt, a new untitled file) the call those modules make.
import { COMMANDS } from '../../../common/shortcuts/commands';
import type { CommandId } from '../../../common/shortcuts/commands';
import { showKeys } from '../../../common/shortcuts/keys';
import { currentPlace } from '../../app/nav/current-place';
import type { Place } from '../../app/nav/current-place';
import { keysNow } from '../../app/shortcuts/bindings';
import { canClosePane } from '../../app/shortcuts/close-pane';
import { projectOf } from '../../app/shortcuts/new-here';
import { RUN } from '../../app/shortcuts/run';
import { projectWindow, sessionWindow } from '../../app/shell/window-mode';
import { platformIsMac } from '../../terminal/platform';
import { canSwitchChat } from '../chat/chat-mode';
import { commandsMain } from '../commands/CommandPalette';
import { promptSteps } from '../chat/prompt-steps';
import { sessionCanImprove, sessionHasCommandCatalog } from '../commands/page-calls';
import { navigateSession, toggleGridView } from '../grid/grid-view';
import { improverMain } from '../prompt-improver/PromptImproverMain';
import { inOrder } from '../project-files/quick-open-match';
import { isList } from '../../../common/unknown-values';

export interface PaletteCommand {
  /** A command of Settings › Shortcuts by its id; the palette's own ones and the places it goes to have ids of their own. */
  id: string;
  label: string;
  group: string;
  /** Its keys as this system writes them, or ''. */
  keys: string;
  run: () => unknown;
  /** A second choice: picked, the box lists these instead of running `run` (one alone is run at once). */
  choices?: () => Promise<PaletteCommand[]>;
  /** Not remembered among the ones used last: a place, a symbol, a choice. */
  transient?: true;
  /** Runs with the box left open (a row of ?, which writes its prefix in the field). */
  stays?: true;
}

type Run = () => unknown;

/** The commands whose keys other modules hear: the same call. */
const ELSEWHERE: Partial<Record<CommandId, Run>> = {
  'new-untitled-file': () => { window.api.openUntitledFile(); },
  'session-overview': () => toggleGridView(),
  'previous-session': () => { navigateSession(-1); },
  'next-session': () => { navigateSession(1); },
  'previous-prompt': () => { promptSteps.run?.(-1); },
  'next-prompt': () => { promptSteps.run?.(1); },
  commands: () => { commandsMain()?.toggleCommandPalette(); },
  'improve-prompt': () => { improverMain()?.openPromptImprover({}); },
};

/** Commands that do something wherever the user is. */
const ANYWHERE = new Set<CommandId>([
  'session-overview', 'previous-session', 'next-session', 'back', 'new', 'new-menu', 'new-untitled-file',
  'new-claude-session', 'new-codex-session', 'new-opencode-session', 'new-terminal',
]);

function inSession(place: Place | null): place is Extract<Place, { kind: 'session' }> {
  return place?.kind === 'session';
}

const chatOnScreen = (place: Place | null): boolean => inSession(place) && promptSteps.run !== null;

/** The commands with a check of their own: the palette itself is not in its list; a session's Improve prompt, Commands and prompts, where it has them. */
const OWN_CHECK: Partial<Record<CommandId, (place: Place | null) => boolean>> = {
  'command-palette': () => false,
  'improve-prompt': place => inSession(place) && sessionCanImprove(place.session),
  commands: place => inSession(place) && sessionHasCommandCatalog(place.session),
  'chat-terminal': place => inSession(place) && canSwitchChat(place.session.sessionId),
  'close-pane': place => inSession(place) && canClosePane(place.session.sessionId),
  'previous-prompt': chatOnScreen,
  'next-prompt': chatOnScreen,
};

const RECENT_KEY = 'commandPalette.recent';
/** The ones on top of the list; more are kept, as some of them may not run where the user is. */
const RECENT_SHOWN = 5;
const RECENT_KEPT = 20;

/** Whether a command can run where the user is: a session's in a session, a project's in a project, the main window's there. */
function availableHere({ id, group }: (typeof COMMANDS)[number], place: Place | null): boolean {
  const own = OWN_CHECK[id];
  if (own) return own(place);
  if (ANYWHERE.has(id)) return true;
  if (group === 'Session') return inSession(place);
  if (group === 'Project' || group === 'Project tabs') return projectOf(place) !== null;
  return !projectWindow() && !sessionWindow();
}

/** The commands used last, the last one first. */
function recentCommands(): string[] {
  let saved: unknown;
  try { saved = JSON.parse(localStorage.getItem(RECENT_KEY) ?? '[]'); } catch { saved = []; }
  return isList(saved) ? saved.filter((id): id is string => typeof id === 'string') : [];
}

export function rememberCommand(id: string): void {
  localStorage.setItem(RECENT_KEY, JSON.stringify([id, ...recentCommands().filter(each => each !== id)].slice(0, RECENT_KEPT)));
}

/** The commands for where the user is, with `more` (the palette's own ones for the place) after them. */
export function paletteCommands(place: Place | null = currentPlace(), more: PaletteCommand[] = []): PaletteCommand[] {
  const mac = platformIsMac();
  return COMMANDS.filter(command => availableHere(command, place)).flatMap((command): PaletteCommand[] => {
    const run = RUN[command.id] ?? ELSEWHERE[command.id];
    return run ? [{ id: command.id, label: command.label, group: command.group, keys: showKeys(keysNow(command.id), mac), run }] : [];
  }).concat(more);
}

/** The five used last among the commands and the places it goes to (`jumps`), the last one first, then the other commands in their order. */
export function usedFirst(commands: PaletteCommand[], jumps: PaletteCommand[] = []): PaletteCommand[] {
  const all = [...commands, ...jumps];
  const used = recentCommands().flatMap(id => all.find(command => command.id === id) ?? []).slice(0, RECENT_SHOWN);
  return [...used, ...commands.filter(command => !used.includes(command))];
}

/** The palette's own commands of the app, beside those of Settings › Shortcuts. */
export function appCommands(): PaletteCommand[] {
  return [{ id: 'app:check-updates', label: 'Check for updates', group: 'App', keys: '', run: () => window.api.updaterCheck() }];
}

/** How well a command answers what was typed: 0 is best, -1 not at all. */
function rankOf(command: PaletteCommand, typed: string, words: string[]): number {
  const label = command.label.toLowerCase();
  const all = `${command.group} ${command.label}`.toLowerCase();
  const ranks = [label.startsWith(typed), label.includes(` ${typed}`), label.includes(typed), words.every(word => all.includes(word))];
  const rank = ranks.indexOf(true);
  if (rank >= 0) return rank;
  return inOrder(label, words.join('')) ? ranks.length : -1;
}

/** The commands a typed text names, the likeliest first; nothing typed is the whole list. */
export function matchCommands(commands: PaletteCommand[], query: string): PaletteCommand[] {
  const typed = query.trim().toLowerCase();
  if (!typed) return commands;
  const words = typed.split(/\s+/);
  return commands
    .map((command, at) => ({ command, at, rank: rankOf(command, typed, words) }))
    .filter(found => found.rank >= 0)
    .sort((a, b) => a.rank - b.rank || a.at - b.at)
    .map(({ command }) => command);
}
