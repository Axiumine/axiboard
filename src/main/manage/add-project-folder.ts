// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// add_project_folder: a project made, or folders attached to one, as a window
// does it. The user says yes first: an attached folder becomes trusted by
// Claude Code in every account, and detaching it does not take that back.
// No .env file is copied into a worktree.

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { ConfirmationDetail } from '../../common/ipc/confirmations-api';
import { narrowed } from '../../common/narrow';
import { fieldsOf, isList } from '../../common/unknown-values';
import { isInside } from '../real-path';
import type { Caller } from '../session-control-read';
import type { Project } from '../session-control-types';
import type { AskUser } from './ask-user';
import type { NewChange } from './change-log';
import { nameProblem } from './change-tools';
import { quoted, visible } from './confirm-text';
import type { ManageSources } from './manage-types';

export interface AddFolderDeps {
  app: Pick<ManageSources, 'ask'>;
  projects: { listProjects(): Project[] };
  askUser: AskUser;
  record: (callerId: string, change: Omit<NewChange, 'sessionId' | 'projectId'>) => number;
  refuse: (message: string) => never;
  home?: () => string;
}

export interface AddFolderArgs {
  op: 'create_project' | 'attach_folder';
  name?: string;
  project?: string;
  folders?: { path: string; mode?: 'in-place' | 'worktree'; branch?: string }[];
}

type Folder = { path: string; mode: string; branch?: string };

const CHANGED = 'A folder changed after the user was asked, so nothing was done.';
const isMade = (value: unknown): value is { id: string } => typeof fieldsOf(value).id === 'string';
const sameName = (a: string, b: string): boolean => a.toLowerCase() === b.toLowerCase();
/** A list of an answer under this name, left out when it has nothing. */
const listed = (name: string, value: unknown): Record<string, unknown> => (isList(value) && value.length ? { [name]: value } : {});

function realFolder(given: string): string | null {
  try {
    const real = fs.realpathSync.native(given);
    return fs.statSync(real).isDirectory() ? real : null;
  } catch {
    return null;
  }
}

/** One folder, by whatever paths: macOS shows its data volume under /System/Volumes/Data too. */
function sameFolder(a: string, b: string): boolean {
  try {
    const one = fs.statSync(a, { bigint: true });
    const other = fs.statSync(b, { bigint: true });
    return one.dev === other.dev && one.ino === other.ino;
  } catch {
    return false;
  }
}

/** Is `folder` the home folder, or above it, also by a path that is not written like the home's? */
function holdsHome(folder: string, home: string): boolean {
  const names = path.relative(path.parse(home).root, home).split(path.sep);
  return sameFolder(folder, home) || names.some((_, from) => sameFolder(path.join(folder, ...names.slice(from)), home));
}

function folderDetail({ path: folder, mode, branch }: Folder): ConfirmationDetail {
  const on = branch ? ` on the branch ${quoted(branch)}` : '';
  return { label: mode === 'worktree' ? 'New worktree of' : 'Folder', value: `${visible(folder)}${on}` };
}

const logged = (op: string, project: { id: string }, folders: Folder[]): Omit<NewChange, 'sessionId' | 'projectId'> => ({
  tool: 'add_project_folder',
  op,
  targetType: 'project',
  targetId: project.id,
  targetProjectId: project.id,
  before: {},
  after: { folders: folders.map((folder) => folder.path) },
  confirmed: true,
});

class AddFolders {
  private readonly deps: AddFolderDeps;

  constructor(deps: AddFolderDeps) {
    this.deps = deps;
  }

  /** The real path of a folder that may be attached: not the whole disk, the home or what holds it. */
  private allowed(given: string): string {
    const { refuse, home = os.homedir } = this.deps;
    if (!path.isAbsolute(given)) refuse('A folder "path" must be absolute.');
    const real = realFolder(given) ?? refuse(`There is no folder at ${given}.`);
    const homeFolder = realFolder(home()) ?? home();
    if (isInside(homeFolder, real) || holdsHome(real, homeFolder) || path.parse(real).root === real) refuse(`${given} is too wide to attach: the whole disk, your home folder and the folders above it are never attached.`);
    return real;
  }

  private foldersOf({ folders = [] }: AddFolderArgs): Folder[] {
    return folders.map(({ path: given, mode = 'in-place', branch }) => ({
      path: this.allowed(given),
      mode,
      ...(mode === 'worktree' && branch ? { branch } : {}),
    }));
  }

  private async askAbout(caller: Caller, title: string, folders: Folder[], signal?: AbortSignal): Promise<void> {
    const trust = { label: 'Also', value: 'Claude Code will trust these folders in every account. Detaching them does not take that back.' };
    await this.deps.askUser(caller, { tool: 'add_project_folder', title, details: [...folders.map(folderDetail), trust] }, signal);
    if (folders.some((folder) => realFolder(folder.path) !== folder.path)) this.deps.refuse(CHANGED);
  }

  async createProject(caller: Caller, args: AddFolderArgs, signal?: AbortSignal) {
    const { app, record, refuse } = this.deps;
    const name = args.name?.trim() || refuse('"create_project" needs "name".');
    const problem = nameProblem(name);
    if (problem) refuse(problem);
    const folders = this.foldersOf(args);
    await this.askAbout(caller, `Create the project ${quoted(name)}`, folders, signal);
    const made = fieldsOf(await app.ask('create-project', { name, folders }));
    if (typeof made.error === 'string') refuse(made.error);
    const project = narrowed(made.project, isMade, 'a project');
    const changeId = record(caller.id, logged('create_project', project, folders));
    return { project: { id: project.id, name }, ...listed('notAttached', made.errors), ...listed('warnings', made.warnings), changeId };
  }

  private chooseProject(wanted: string | undefined): Project {
    const { projects, refuse } = this.deps;
    const given = wanted ?? refuse('"attach_folder" needs "project".');
    const rows = projects.listProjects();
    return rows.find((row) => row.id === given) ?? rows.find((row) => sameName(row.name, given)) ?? refuse(`No project named "${given}".`);
  }

  /** One at a time, so that one that fails says why and the others are still attached. */
  private async attach(projectId: string, folders: Folder[]) {
    const attached: Folder[] = [];
    const notAttached: string[] = [];
    const warnings: string[] = [];
    for (const folder of folders) {
      const { error, warning } = fieldsOf(await this.deps.app.ask('attach-project-folder', projectId, folder));
      if (typeof error === 'string') notAttached.push(`${folder.path}: ${error}`);
      else attached.push(folder);
      if (typeof warning === 'string') warnings.push(`${folder.path}: ${warning}`);
    }
    return { attached, notAttached, warnings };
  }

  async attachFolders(caller: Caller, args: AddFolderArgs, signal?: AbortSignal) {
    const { record, refuse } = this.deps;
    const project = this.chooseProject(args.project);
    const folders = this.foldersOf(args);
    if (!folders.length) refuse('"attach_folder" needs "folders".');
    await this.askAbout(caller, `Attach folders to the project ${quoted(project.name)}`, folders, signal);
    const { attached, notAttached, warnings } = await this.attach(project.id, folders);
    if (!attached.length) refuse(notAttached.join('\n'));
    return {
      project: { id: project.id, name: project.name },
      attached: attached.map((folder) => folder.path),
      ...listed('notAttached', notAttached),
      ...listed('warnings', warnings),
      changeId: record(caller.id, logged('attach_folder', project, attached)),
    };
  }
}

export function createAddProjectFolder(deps: AddFolderDeps) {
  const folders = new AddFolders(deps);
  return (caller: Caller, args: AddFolderArgs, signal?: AbortSignal) => (args.op === 'create_project' ? folders.createProject(caller, args, signal) : folders.attachFolders(caller, args, signal));
}
