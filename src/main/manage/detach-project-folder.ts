// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// detach_project_folder: folders taken off a project, as Detach in its settings
// does it, after one yes of the user's for the whole call. Nothing on disk is
// deleted: no file, no worktree, no branch. A path is matched as it is stored,
// as text: what is detached is often not there any more.

import path from 'node:path';
import type { ConfirmationDetail } from '../../common/ipc/confirmations-api';
import { fieldsOf } from '../../common/unknown-values';
import type { Caller } from '../session-control-read';
import type { Project } from '../session-control-types';
import type { AskUser } from './ask-user';
import type { NewChange } from './change-log';
import { quoted, visible } from './confirm-text';
import { presenceOf, type Mounts, type Presence } from './folder-presence';
import type { ManageSources } from './manage-types';

export interface DetachFolderDeps {
  app: Pick<ManageSources, 'ask'>;
  projects: { listProjects(): Project[]; listProjectFolders(id: string): { path: string }[] };
  reads: { projectOfSession(id: string): Project | null | undefined };
  askUser: AskUser;
  record: (callerId: string, change: Omit<NewChange, 'sessionId' | 'projectId'>) => number;
  refuse: (message: string) => never;
  mounts?: Mounts;
}

export interface DetachFolderArgs {
  project?: string;
  folders?: string[];
  missing?: boolean;
}

interface Target {
  path: string;
  presence: Presence;
}

/** What a call is about: the folders to ask for, and why the others stay. */
interface Chosen {
  targets: Target[];
  notDetached: string[];
}

const LABELS: Record<Presence, string> = { there: 'Folder', gone: 'Folder that no longer exists', unknown: 'Folder that cannot be reached' };
const KEPT: ConfirmationDetail = { label: 'Also', value: 'Nothing on disk is deleted: files, worktrees and branches stay.' };
const NOT_ATTACHED = 'not attached to this project';
const UNTOLD = 'cannot tell whether it is gone: its disk may not be mounted, or it cannot be read';
const NOT_GONE = 'no longer known to be gone';

const sameName = (a: string, b: string): boolean => a.toLowerCase() === b.toLowerCase();

const detail = ({ path: folder, presence }: Target): ConfirmationDetail => ({ label: LABELS[presence], value: visible(folder) });

const logged = (project: Project, folders: string[]): Omit<NewChange, 'sessionId' | 'projectId'> => ({
  tool: 'detach_project_folder',
  op: 'detach_folder',
  targetType: 'project',
  targetId: project.id,
  targetProjectId: project.id,
  before: { folders },
  after: {},
  confirmed: true,
});

class DetachFolders {
  private readonly deps: DetachFolderDeps;

  constructor(deps: DetachFolderDeps) {
    this.deps = deps;
  }

  /** As add_project_folder: any project by id or name, as the user says yes to it. */
  private chooseProject(callerId: string, wanted: string | undefined): Project {
    const { projects, reads, refuse } = this.deps;
    if (wanted === undefined) return reads.projectOfSession(callerId) ?? refuse('This session is not in a project: name one with "project".');
    const rows = projects.listProjects();
    return rows.find((row) => row.id === wanted) ?? rows.find((row) => sameName(row.name, wanted)) ?? refuse(`No project named "${wanted}".`);
  }

  private attached(projectId: string): string[] {
    return this.deps.projects.listProjectFolders(projectId).map((folder) => folder.path);
  }

  private target(folder: string, attached: string[]): Target {
    return { path: folder, presence: presenceOf(folder, attached, this.deps.mounts) };
  }

  private named(folders: string[], attached: string[]): Chosen {
    if (!folders.every((folder) => path.isAbsolute(folder))) this.deps.refuse('A folder "path" must be absolute.');
    const wanted = [...new Set(folders)];
    return {
      targets: wanted.filter((folder) => attached.includes(folder)).map((folder) => this.target(folder, attached)),
      notDetached: wanted.filter((folder) => !attached.includes(folder)).map((folder) => `${folder}: ${NOT_ATTACHED}`),
    };
  }

  private gone(attached: string[]): Chosen {
    const seen = attached.map((folder) => this.target(folder, attached));
    return {
      targets: seen.filter((folder) => folder.presence === 'gone'),
      notDetached: seen.filter((folder) => folder.presence === 'unknown').map((folder) => `${folder.path}: ${UNTOLD}`),
    };
  }

  private choose({ folders, missing }: DetachFolderArgs, projectId: string): Chosen {
    if ((folders === undefined) !== !!missing) this.deps.refuse('Give "folders" or "missing": true, one of the two.');
    const attached = this.attached(projectId);
    return folders ? this.named(folders, attached) : this.gone(attached);
  }

  /** Why a folder the user said yes to is not detached after all, or null: things move while they read. */
  private changed(projectId: string, folder: string, onlyGone: boolean): string | null {
    const attached = this.attached(projectId);
    if (!attached.includes(folder)) return NOT_ATTACHED;
    return onlyGone && this.target(folder, attached).presence !== 'gone' ? NOT_GONE : null;
  }

  /** One at a time, so that one that fails says why and the others are still detached. */
  private async detach(projectId: string, { targets, notDetached }: Chosen, onlyGone: boolean) {
    const detached: string[] = [];
    const kept = [...notDetached];
    for (const { path: folder } of targets) {
      // No options: the checkout of a worktree stays where it is.
      const why = this.changed(projectId, folder, onlyGone) ?? fieldsOf(await this.deps.app.ask('detach-project-folder', projectId, folder))['error'];
      if (typeof why === 'string') kept.push(`${folder}: ${why}`);
      else detached.push(folder);
    }
    return { detached, notDetached: kept };
  }

  async run(caller: Caller, args: DetachFolderArgs, signal?: AbortSignal) {
    const found = this.chooseProject(caller.id, args.project);
    const project = { id: found.id, name: found.name };
    const chosen = this.choose(args, found.id);
    if (!chosen.targets.length) return { project, detached: [], notDetached: chosen.notDetached };
    const title = `Detach folders from the project ${quoted(found.name)}`;
    await this.deps.askUser(caller, { tool: 'detach_project_folder', title, details: [...chosen.targets.map(detail), KEPT] }, signal);
    const done = await this.detach(found.id, chosen, !!args.missing);
    return { project, ...done, ...(done.detached.length ? { changeId: this.deps.record(caller.id, logged(found, done.detached)) } : {}) };
  }
}

export function createDetachProjectFolder(deps: DetachFolderDeps) {
  const folders = new DetachFolders(deps);
  return (caller: Caller, args: DetachFolderArgs, signal?: AbortSignal) => folders.run(caller, args, signal);
}
