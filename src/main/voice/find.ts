// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the user calls by its name: a project, a session, a file of the project
// they are in, a phase or a todo of a plan. It finds, and never chooses: when
// there are several, the user does (immediate.ts). The names it gives are for
// the user's eyes, on one line with nothing hidden in them, as a session may
// have written them; a model gets references (conversation.ts).

import path from 'node:path';
import type { AppCommand } from '../../common/shortcuts/app-commands';
import { shortName } from '../manage/confirm-text';
import type { FolderFiles } from '../quick-open';
import type { PlanTools } from '../session-control-tools';
import type { Project, ProjectFolder, ProjectSessionRow } from '../session-control-types';
import type { Kind } from './grammar';
import { likeness, withoutDots, type Likeness } from './names';

export interface Thing {
  kind: Kind;
  id: string;
  /** As the user knows it. */
  name: string;
  /** What tells it from another with the same name. */
  where: string;
  /** When it was used last, where there may be two of the same name in the same place. */
  at?: number;
  opens: AppCommand;
}

/** The things of each likeness, the likeliest to be meant first. */
export type Found = Record<Likeness, Thing[]>;

export interface FinderDeps {
  projects: {
    listProjects(): Project[];
    listProjectFolders(projectId: string): ProjectFolder[];
    listProjectSessions(projectId: string): ProjectSessionRow[];
  };
  plans: Pick<PlanTools, 'read'> | undefined;
  isRunning: (sessionId: string) => boolean;
  fileNames: (folders: string[]) => Promise<FolderFiles[]>;
}

/** What is looked for; `projectId`: the project the user is in, whose files, phases and todos alone are meant. */
export interface Look {
  names: readonly string[];
  kinds: readonly Kind[];
  projectId: string | null;
}

/** A thing with the other names it goes by. */
type Named = Thing & { also?: readonly string[] };

const ORDER: readonly Likeness[] = ['same', 'part', 'near'];

const modifiedAt = ({ modified }: ProjectSessionRow): number => new Date(modified ?? 0).getTime();
/** As the user reads it: found by all of its name. */
const shown = (thing: Thing): Thing => ({ ...thing, name: shortName(thing.name), where: shortName(thing.where) });
const titleOf = (row: ProjectSessionRow): string => row.name || row.aiTitle || row.summary || row.firstPrompt || '';

export class Finder {
  readonly #deps: FinderDeps;

  constructor(deps: FinderDeps) {
    this.#deps = deps;
  }

  async find({ names, kinds, projectId }: Look): Promise<Found> {
    const found: Found = { same: [], part: [], near: [] };
    const all = await Promise.all(kinds.map(async (kind) => this.#things[kind](projectId)));
    for (const { also = [], ...thing } of all.flat()) {
      const asked = thing.kind === 'file' ? names.map(withoutDots) : names;
      const likes = asked.flatMap((said) => [thing.name, ...also].map((name) => likeness(said, name)));
      const best = ORDER.find((like) => likes.includes(like));
      if (best) found[best].push(shown(thing));
    }
    return found;
  }

  /** The projects, the ones at work first. */
  projects(): Thing[] {
    return this.#projects().map(shown);
  }

  #projects(): Thing[] {
    const rows = this.#deps.projects.listProjects();
    return [...rows.filter(({ status }) => status !== 'done'), ...rows.filter(({ status }) => status === 'done')].map(({ id, name, status }) => ({ kind: 'project', id, name, where: status === 'done' ? 'Project, done' : 'Project', opens: { kind: 'project', projectId: id } }));
  }

  readonly #things: Readonly<Record<Kind, (projectId: string | null) => Named[] | Promise<Named[]>>> = {
    project: () => this.#projects(),
    session: () => this.#sessions(),
    file: (projectId) => this.#files(projectId),
    phase: (projectId) => this.#entries('phase', projectId),
    todo: (projectId) => this.#entries('todo', projectId),
  };

  /** Those not put away, of every project: the ones that run first, then the last used. A session in a folder of two projects is there once. */
  #sessions(): Thing[] {
    const { isRunning, projects } = this.#deps;
    const rows = projects.listProjects().flatMap((project) => projects.listProjectSessions(project.id).map((row) => ({ row, project })));
    const own = rows.filter(({ row, project }) => row.projectId === project.id);
    const once = new Map([...rows, ...own].filter(({ row }) => row.type !== 'terminal' && !row.archived && titleOf(row)).map((each) => [each.row.sessionId, each]));
    return [...once.values()]
      .sort((a, b) => Number(isRunning(b.row.sessionId)) - Number(isRunning(a.row.sessionId)) || modifiedAt(b.row) - modifiedAt(a.row))
      .map(({ row, project }) => ({
        kind: 'session',
        id: row.sessionId,
        name: titleOf(row),
        where: `Session of ${project.name}${isRunning(row.sessionId) ? ', running' : ''}`,
        ...(row.modified && { at: modifiedAt(row) }),
        opens: { kind: 'session', sessionId: row.sessionId },
      }));
  }

  /** The files of the project the user is in: with none, there are none. */
  async #files(projectId: string | null): Promise<Named[]> {
    const { fileNames, projects } = this.#deps;
    const project = projects.listProjects().find(({ id }) => id === projectId);
    if (!project) return [];
    const lists = await fileNames([...new Set([project.root, ...projects.listProjectFolders(project.id).map((folder) => folder.path)])]);
    return lists.flatMap(({ folder, files }) =>
      files.map((rel): Named => {
        const { name, base } = path.posix.parse(rel);
        return {
          kind: 'file',
          id: path.join(folder, rel),
          name: base,
          also: [name, rel],
          where: path.posix.join(path.basename(folder), path.posix.dirname(rel)),
          opens: { kind: 'file', projectId: project.id, folder, path: rel },
        };
      }),
    );
  }

  /** The open phases or todos, of the project the user is in, or of every one when they are in none. */
  #entries(kind: 'phase' | 'todo', projectId: string | null): Thing[] {
    const { plans, projects } = this.#deps;
    return projects
      .listProjects()
      .filter(({ id }) => !projectId || id === projectId)
      .flatMap(({ id, name }) => {
        const plan = plans?.read(id);
        if (!plan || 'error' in plan) return [];
        const entries = kind === 'phase' ? plan.phases : plan.todos;
        return entries
          .filter(({ done, archivedAt }) => !done && !archivedAt)
          .map((entry): Thing => ({
            kind,
            id: entry.id,
            name: entry.title ?? entry.text ?? '',
            where: `${kind === 'phase' ? 'Phase' : 'Todo'} of ${name}`,
            opens: { kind: 'project', projectId: id, tab: kind === 'phase' ? 'plan' : 'todos' },
          }));
      });
  }
}
