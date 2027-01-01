// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the command palette offers: the views of where the interface is, the projects, the sessions and the actions.
import { matchCommands, recentFirst } from '@axiboard/shared/palette-match';
import { projectOf } from '@axiboard/shared/session-places';
import { sessionTitle, type Session } from '@axiboard/shared/session-rows';
import { keyOf, type Shortcuts } from './commands';
import type { Choice, ViewDefinition, ViewTarget } from './contract';
import { keyLabel } from './key-store';
import type { LiveSessions } from './live-sessions';
import { listedProjects, sessionsOf } from './sidebar-model';
import { fits, plainTarget } from './tabs-model';

export interface Command {
  readonly id: string;
  readonly label: string;
  readonly group: string;
  readonly run: () => void;
  /** The keys that run it, as the palette shows them. */
  readonly keys?: string;
}

export interface CommandSources {
  readonly views: readonly ViewDefinition[];
  readonly target: ViewTarget;
  readonly data: Pick<LiveSessions, 'projects' | 'folders'>;
  readonly open: (viewId: string | undefined, target: ViewTarget) => void;
  /** The shell's own: quit, zoom and the like. */
  readonly actions: readonly Command[];
}

const GROUPS = { app: 'Axiboard', project: 'Project', session: 'Session' } as const;

function viewCommands({ views, target, open }: CommandSources): Command[] {
  return views.filter((view) => !view.hidden && fits(view.scope, target)).map((view) => ({ id: `view:${view.id}`, label: view.title, group: GROUPS[view.scope], run: () => open(view.id, view.scope === 'app' ? {} : plainTarget(target)) }));
}

function placeCommands({ data, open }: CommandSources): Command[] {
  const projects = listedProjects(data.projects);
  const sessionCommand = (session: Session): Command => {
    const owner = projectOf(session, data.projects);
    return {
      id: `session:${session.sessionId}`,
      label: sessionTitle(session),
      group: `Go to session · ${owner?.name ?? 'no project'}`,
      run: () => open(undefined, { sessionId: session.sessionId, folder: session.projectPath, ...(owner ? { projectId: owner.id } : {}) }),
    };
  };
  return [...projects.map((project) => ({ id: `project:${project.id}`, label: project.name, group: 'Go to project', run: () => open(undefined, { projectId: project.id, folder: project.root }) })), ...sessionsOf(data).map(sessionCommand)];
}

export const commandsOf = (sources: CommandSources): Command[] => [...viewCommands(sources), ...sources.actions, ...placeCommands(sources)];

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

/** The commands a typed text names; with nothing typed, the ones used last first. */
export function choicesFor(commands: readonly Command[], recent: readonly string[], query: string): Choice[] {
  const ordered = query.trim() ? bestFirst([...commands], query) : recentFirst(recent, [...commands]);
  return ordered.map((command) => ({ id: command.id, title: command.label, detail: command.keys ? `${command.group} · ${command.keys}` : command.group }));
}
