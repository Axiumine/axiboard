// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the command palette offers: the views of where the interface is, the projects, the sessions and the actions.
import { matchCommands, recentFirst } from '@axiboard/shared/palette-match';
import { projectOf } from '@axiboard/shared/session-places';
import { sessionTitle, type Session } from '@axiboard/shared/session-rows';
import { keyOf, type Shortcuts } from './commands';
import { startTarget } from './complete-target';
import type { Choice, ViewDefinition, ViewTarget } from './contract';
import { keyLabel } from './key-store';
import type { LiveSessions } from './live-sessions';
import { PLACES } from './place-commands';
import { plainText } from './plain-text';
import { listedProjects, sessionsOf } from './sidebar-model';
import { fits, plainTarget } from './tabs-model';

export interface Command {
  readonly id: string;
  readonly label: string;
  readonly group: string;
  readonly run: () => void;
  /** The keys that run it, as the palette shows them. */
  readonly keys?: string;
  /** It goes to a place by its name: listed once something is typed, unless it was used last. */
  readonly jump?: 'project' | 'session';
}

export interface CommandSources {
  readonly views: readonly ViewDefinition[];
  readonly target: ViewTarget;
  /** Where the user is, for what is made new; the target when not said. */
  readonly where?: ViewTarget | undefined;
  readonly data: Pick<LiveSessions, 'projects' | 'folders'>;
  readonly open: (viewId: string | undefined, target: ViewTarget) => void;
  /** The shell's own: quit, zoom and the like. */
  readonly actions: readonly Command[];
}

const GROUPS = { app: 'Axiboard', project: 'Project', session: 'Session' } as const;

/** The desktop's names of the views of the Git tab. */
const GIT: ReadonlyMap<string, string> = new Map([
  ['git.changes', 'Git: Changes'],
  ['git.graph', 'Git: History'],
  ['git.settings', 'Git: Settings'],
  ['github.pulls', 'Git: Pull Requests'],
  ['github.issues', 'Git: Issues'],
  ['github.actions', 'Git: Actions'],
  ['worktrees.list', 'Git: Worktrees'],
  ['gitlab.mrs', 'Git: GitLab Merge Requests'],
  ['gitlab.issues', 'Git: GitLab Issues'],
  ['gitlab.pipelines', 'Git: GitLab Pipelines'],
]);

/** The group of a row that acts on the project in front: it says which. */
function groupIn(group: string, { target, data }: CommandSources): string {
  const project = data.projects.find((one) => one.id === target.projectId);
  return project ? `${group} · ${project.name}` : group;
}

/** The row of a view that is on none of the offered commands (place-commands.ts). */
function viewRow(view: ViewDefinition, sources: CommandSources): Command {
  const { open } = sources;
  const git = GIT.get(view.id);
  const named = git ? { label: git, group: 'Git' } : { label: view.title, group: GROUPS[view.scope] };
  const group = view.scope === 'project' ? groupIn(named.group, sources) : named.group;
  return { id: `view:${view.id}`, label: named.label, group, run: () => open(view.id, opened(view, sources)) };
}

/** "New session" starts where the user is; another page of the whole app is of no place. */
function opened(view: ViewDefinition, { target, where = target }: CommandSources): ViewTarget {
  if (view.id === 'sessions.new') return startTarget(where);
  return view.scope === 'app' ? {} : plainTarget(target);
}

/** The offered commands of a project, as "New track…", say which one too. */
const actionRows = (sources: CommandSources): Command[] => sources.actions.map((command) => (command.group === GROUPS.project ? { ...command, group: groupIn(command.group, sources) } : command));

function viewCommands(sources: CommandSources): Command[] {
  const { views, target, actions } = sources;
  const offered = new Set(actions.map(({ id }) => id));
  const covered = new Set(PLACES.filter(({ id, focusOn }) => !focusOn && offered.has(id)).map(({ view }) => view));
  return views.filter((view) => !view.hidden && fits(view.scope, target) && !covered.has(view.id)).map((view) => viewRow(view, sources));
}

function placeCommands({ data, open }: CommandSources): Command[] {
  const projects = listedProjects(data.projects);
  const sessionCommand = (session: Session): Command => {
    const owner = projectOf(session, data.projects);
    const title = sessionTitle(session);
    return {
      id: `session:${session.sessionId}`,
      // Its agent's name after it, as on the desktop, so that typing that name finds it.
      label: session.agentName ? `${title} · ${session.agentName}` : title,
      jump: 'session',
      group: `Go to session · ${owner?.name ?? 'no project'}`,
      run: () => open(undefined, { sessionId: session.sessionId, folder: session.projectPath, ...(owner ? { projectId: owner.id } : {}) }),
    };
  };
  return [...projects.map((project) => ({ id: `project:${project.id}`, label: project.name, group: 'Go to project', jump: 'project' as const, run: () => open(undefined, { projectId: project.id, folder: project.root }) })), ...sessionsOf(data).map(sessionCommand)];
}

export const commandsOf = (sources: CommandSources): Command[] => [...viewCommands(sources), ...actionRows(sources), ...placeCommands(sources)];

/** The offered commands as the palette lists them: each with its key after the prefix, and without the palette itself. */
export function offeredRows(offered: readonly Command[], shortcuts: Shortcuts, prefixKey: string): Command[] {
  const rows = offered.filter((command) => command.id !== 'command-palette');
  return rows.map((command) => {
    const key = keyOf(command.id, shortcuts);
    return key === null ? command : { ...command, keys: `${keyLabel(prefixKey)} ${keyLabel(key)}` };
  });
}

/** As matchCommands orders them, but a label that is just what was typed comes before the ones that only start so. */
export function bestFirst<T extends { label: string; group: string }>(commands: T[], query: string): T[] {
  const typed = query.trim().toLowerCase();
  const exact = (command: T): number => Number(command.label.toLowerCase() === typed);
  return matchCommands(commands, query).sort((a, b) => exact(b) - exact(a));
}

const SESSIONS = '>!';

/**
 * What a typed text names, the likeliest first; as on the desktop, `>!` names the open sessions alone and `>` changes
 * nothing. With nothing typed, the ones used last and then the commands: a place is listed once it is typed.
 */
function listed(commands: readonly Command[], recent: readonly string[], query: string): Command[] {
  if (query.startsWith(SESSIONS))
    return bestFirst(
      commands.filter(({ jump }) => jump === 'session'),
      query.slice(SESSIONS.length),
    );
  const typed = query.replace(/^>/, '');
  if (typed.trim()) return bestFirst([...commands], typed);
  return recentFirst(
    recent,
    commands.filter(({ jump }) => !jump),
    commands.filter(({ jump }) => jump),
  );
}

export function choicesFor(commands: readonly Command[], recent: readonly string[], query: string): Choice[] {
  // Titles and names are others' text: drawn without control characters.
  return listed(commands, recent, query).map((command) => ({ id: command.id, title: plainText(command.label), detail: plainText(command.keys ? `${command.group} · ${command.keys}` : command.group) }));
}
