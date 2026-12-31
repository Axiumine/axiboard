// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Which scheduled tasks a session may write, turn on or run: those that would
// run with nothing of their own but a model and an effort, in an open project,
// in a folder that has the tools, with a CLI that is on.

import { isReviewPrompt } from '../activity/scheduled-review';
import type { Caller } from '../session-control-read';
import { TURNED_OFF } from '../session-control-messages';
import type { Project, ProjectFolder, Track } from '../session-control-types';
import type { ManageSources, ScheduleInfo } from './manage-types';
import type { ReadScope } from './read-scope';
import { hasOwnOptions } from './schedule-words';
import { NOT_YOURS } from './session-changes';

export interface ScheduleRulesDeps {
  app: Pick<ManageSources, 'schedules'>;
  projects: {
    listProjects(): Project[];
    listProjectFolders(projectId: string): ProjectFolder[];
    listTracks(projectId: string): Track[];
    resolveScheduleContext(spec: { projectId?: string | null; trackId: string | null; cwd?: string | null; cli?: string | null; agentProfileId?: string }): { target: { projectPath: string }; runtime?: string; error?: string };
  };
  reads: { rowOf(id: string): { projectPath?: string | null }; projectOfSession(id: string): Project | null | undefined };
  scope: Pick<ReadScope, 'mayLookInto'>;
  projectByFolder: (rows: Project[], folder: string) => Project | null;
  settingsFor: (folder: string) => { agentSessions?: boolean };
  isCliEnabled: (cli: string) => boolean;
  refuse: (message: string) => never;
}

/** Where a task runs, as far as a question says it. */
export interface Placed {
  project: Project | null | undefined;
  folder: string;
  cli: string;
}

export type Where = Pick<ScheduleInfo, 'projectId' | 'trackId' | 'cwd' | 'cli' | 'agentProfileId'>;

const OWN_OPTIONS = 'That task has session options of its own, such as permissions, arguments or a command: only the user can change it, turn it on or run it.';
const REVIEW = 'Only the user can make or run a review of the harness: they do it from the Activity tab of the project.';

export function createScheduleRules(deps: ScheduleRulesDeps) {
  const { app, projects, reads, scope, refuse } = deps;

  function projectOf({ projectId, cwd }: Where): Project | null | undefined {
    const rows = projects.listProjects();
    return projectId ? rows.find((row) => row.id === projectId) : deps.projectByFolder(rows, cwd ?? '');
  }

  /** A task the caller may see: of its project or its folder, or of any when it reads every project. */
  function find(caller: Caller, id: string | undefined): ScheduleInfo {
    const wanted = id ?? refuse('This "op" needs "id": read_axiboard "schedules" lists the tasks.');
    const schedule = app.schedules().find((row) => row.id === wanted) ?? refuse(`There is no scheduled task with the id "${wanted}".`);
    const own = !schedule.projectId && schedule.cwd === reads.rowOf(caller.id).projectPath;
    return own || scope.mayLookInto(caller.id, projectOf(schedule)?.id ?? null) ? schedule : refuse(NOT_YOURS);
  }

  function checkOpen(project: Project | null | undefined, trackId: string | null): void {
    if (!project) return;
    if (project.status === 'done') refuse(`${project.name} is closed: reopen it first.`);
    const track = projects.listTracks(project.id).find((row) => row.id === trackId);
    if (track?.status === 'done') refuse(`The track ${track.name} is done: reopen it first.`);
  }

  /** Where a task there would run, when it may: its CLI is the one it names, else the track's. */
  function placed(where: Where): Placed {
    const context = projects.resolveScheduleContext(where);
    if (context.error) refuse(context.error);
    const folder = context.target.projectPath;
    const project = projectOf(where);
    checkOpen(project, where.trackId);
    if (!deps.settingsFor(folder).agentSessions) refuse(TURNED_OFF);
    const cli = where.cli || context.runtime || 'claude';
    if (!deps.isCliEnabled(cli)) refuse(`${cli} is turned off in Axiboard's settings.`);
    return { project, folder, cli };
  }

  function checkPrompt(prompt: string): string {
    if (!prompt.trim() || prompt.includes('\0')) refuse('"prompt" must not be blank or contain NUL characters.');
    return isReviewPrompt(prompt) ? refuse(REVIEW) : prompt.trim();
  }

  /** A task that may be written, turned on or run as it is. */
  function allowed(schedule: ScheduleInfo): Placed {
    if (hasOwnOptions(schedule.sessionConfig)) refuse(OWN_OPTIONS);
    checkPrompt(schedule.prompt);
    return placed(schedule);
  }

  return { find, placed, allowed, checkPrompt };
}

export type ScheduleRules = ReturnType<typeof createScheduleRules>;
