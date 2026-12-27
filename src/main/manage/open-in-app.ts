// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// open_in_axiboard: a tab of a project, a session or a file, shown in the
// window of the user who is looking at the session that asks. To anyone else it
// opens nothing, so a session never takes the screen from what the user does.

import fs from 'node:fs';
import path from 'node:path';
import { messageIn } from '../../common/unknown-values';
import { readPreviewFile } from '../project-files';
import { isInside, realOrResolved } from '../real-path';
import type { Caller } from '../session-control-read';
import type { Project, ProjectFolder } from '../session-control-types';
import type { ReadScope } from './read-scope';

/** What the app's windows give (app/session-control-wiring.ts). */
export interface ScreenSources {
  /** Whether the session is in front of someone (desktop-notifications.ts createLookingCheck). */
  isLooking: (sessionId: string) => boolean;
  inOwnWindow: (sessionId: string) => boolean;
  hasPendingDiff: (sessionId: string) => boolean;
  send: (channel: string, ...args: unknown[]) => void;
}

export interface OpenInAppDeps {
  app: { screen: ScreenSources };
  reads: {
    rowOf(id: string): { projectPath?: string | null };
    projectOfSession(id: string): Project | null | undefined;
  };
  projects: {
    listProjects(): Project[];
    listProjectFolders(projectId: string): ProjectFolder[];
  };
  scope: Pick<ReadScope, 'mayName' | 'idToRead'>;
  /** The id a session has now, whatever it had before. */
  currentId: (id: string) => string;
  refuse: (message: string) => never;
}

interface OpenArgs {
  op: 'project_tab' | 'session' | 'file';
  tab?: string;
  project?: string;
  sessionId?: string;
  path?: string;
  line?: number;
}

type Answer = { opened: true } | { opened: false; why: string };

const NOT_LOOKING = 'The user is not looking at this session, so nothing was opened.';
const OWN_WINDOW = 'This session is in a window of its own: only a file can be opened from there.';
const OUTSIDE = 'Only files in the folders of the projects can be opened.';
const NO_FILE = 'There is no file at this path.';
const DIFF = 'A diff waits for the user in that panel: nothing was opened, so that it stays.';
const NO_SESSION = 'There is no session with this id that you can open.';

/** The real path of a file in a project's folder, and that folder; links that lead out are followed first. */
function fileToShow({ projects, reads, refuse }: OpenInAppDeps, callerId: string, given: string): { file: string; root: string } {
  const folder = reads.rowOf(callerId).projectPath;
  if (!path.isAbsolute(given) && !folder) refuse('This session has no folder: give a full path.');
  const full = path.resolve(folder ?? '', given);
  const file = realOrResolved(full);
  const root =
    projects
      .listProjects()
      .flatMap((project) => [project.root, ...projects.listProjectFolders(project.id).map((own) => own.path)])
      .map((own) => realOrResolved(own))
      .find((own) => isInside(file, own)) ?? refuse(OUTSIDE);
  const stat = fs.statSync(file, { throwIfNoEntry: false }) ?? refuse(NO_FILE);
  return stat.isFile() ? { file, root } : refuse('That is not a file.');
}

function showFile(deps: OpenInAppDeps, callerId: string, { path: given, line }: OpenArgs): Answer {
  const {
    app: { screen },
    refuse,
  } = deps;
  const { file, root } = fileToShow(deps, callerId, given ?? refuse('"file" needs "path".'));
  if (screen.hasPendingDiff(callerId)) refuse(DIFF);
  let read: ReturnType<typeof readPreviewFile>;
  try {
    read = readPreviewFile(file, root);
  } catch (err) {
    return refuse(String(messageIn(err)));
  }
  screen.send('mcp-open-file', callerId, { ...read, ...(line === undefined ? {} : { line }) });
  return { opened: true };
}

/** The session to show for the id an agent has: the one it has now, or the one the user gave it to read. */
function sessionToShow({ refuse, scope, currentId }: OpenInAppDeps, callerId: string, given: string): string {
  const id = currentId(given);
  return scope.idToRead(callerId, given, id) ?? (scope.mayName(callerId, id) ? id : refuse(NO_SESSION));
}

/** What the window is asked to go to. */
function destination(deps: OpenInAppDeps, callerId: string, { op, tab, project: given, sessionId }: OpenArgs) {
  const { projects, reads, refuse } = deps;
  if (op === 'session') return { kind: 'session', sessionId: sessionToShow(deps, callerId, sessionId ?? refuse('"session" needs "sessionId".')) };
  const wanted = tab ?? refuse('"project_tab" needs "tab".');
  const rows = projects.listProjects();
  const project = given === undefined ? (reads.projectOfSession(callerId) ?? refuse('This session is not in a project: name one with "project".')) : (rows.find((row) => row.id === given) ?? rows.find((row) => row.name.toLowerCase() === given.toLowerCase()) ?? refuse(`No project named "${given}".`));
  return { kind: 'project_tab', projectId: project.id, tab: wanted };
}

export function createOpenInApp(deps: OpenInAppDeps) {
  return (caller: Caller, args: OpenArgs): Answer => {
    const { screen } = deps.app;
    if (!screen.isLooking(caller.id)) return { opened: false, why: NOT_LOOKING };
    if (args.op === 'file') return showFile(deps, caller.id, args);
    if (screen.inOwnWindow(caller.id)) return { opened: false, why: OWN_WINDOW };
    screen.send('open-in-app', destination(deps, caller.id, args));
    return { opened: true };
  };
}
