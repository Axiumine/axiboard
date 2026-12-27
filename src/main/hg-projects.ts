// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// hg-projects.ts — the Mercurial twin of what the Git tab asks of projects.ts, by the same names and arguments
// (vcs-router.ts sends the calls here). Every call that names a folder checks it is one of the project's
// repositories first (hg-folders.ts).

import type { Method } from './ipc/handler-types';
import type { VcsSide } from './vcs-router';
import { generateCommitMessage } from './commit-message';
import { readRepositories } from './git-overview';
import * as hg from './hg';
import { hgFolders, keepProjectHgignore, requireHgFolder } from './hg-folders';
import type { HgDb } from './hg-folders';
import { hgGraphCalls } from './hg-projects-graph';
import type { SharedGraph } from './hg-projects-graph';
import { hgRootOf } from './hg-status';
import { fieldsOf, isList, isRecord, messageOf } from '../common/unknown-values';

const PROJECT_REPO_LABEL = 'project';
const STATUS_TTL_MS = 30 * 1000;

export interface HgProjectsDeps {
  db: HgDb;
  send: (channel: string, ...args: unknown[]) => void;
  /** The repository settings, preferences and avatars are not Git's or Mercurial's: git-graph-service.ts keeps both. */
  graph: SharedGraph;
}

type FolderCall = (dir: string, ...rest: unknown[]) => unknown;

type Trash = NonNullable<NonNullable<Parameters<typeof hg.discardFiles>[2]>['trash']>;

const isText = (value: unknown): value is string => typeof value === 'string';
const isTrash = (value: unknown): value is Trash => typeof value === 'function';

/** The paths a call names: null for all of them, and none for what is not a list of names. */
const pathList = (value: unknown): string[] | null => {
  if (value === null) return null;
  return isList(value) && value.every(isText) ? value : [];
};

/** A call on one of the project's repositories: (projectId, folderPath, ...the rest). */
const onFolder =
  (db: HgDb, call: FolderCall): Method =>
  (id: unknown, folderPath: unknown, ...rest: unknown[]) =>
    call(requireHgFolder(db, id, folderPath), ...rest);

function folderInfoReader(): (folderPath: string, opts?: { force?: boolean }) => Promise<object> {
  const cache = new Map<string, { at: number; status: object }>();
  return async (folderPath, { force = false } = {}) => {
    const cached = cache.get(folderPath);
    if (!force && cached && Date.now() - cached.at < STATUS_TTL_MS) return cached.status;
    let status: object = { git: false };
    if (hgRootOf(folderPath) !== null) {
      try {
        status = { git: true, ...(await hg.status(folderPath)) };
      } catch {
        /* hg missing or unreadable: no badge */
      }
    }
    cache.set(folderPath, { at: Date.now(), status });
    return status;
  };
}

/** The calls about a project's folders as a whole. */
function projectCalls(db: HgDb) {
  const folderGitInfo = folderInfoReader();
  return {
    folderGitInfo,
    folderGitStatus: async (id: unknown, opts?: unknown) => {
      const byPath: Record<string, object> = {};
      const force = isRecord(opts) && opts['force'] === true;
      await Promise.all(
        hgFolders(db, String(id)).map(async (folder) => {
          byPath[folder.path] = await folderGitInfo(folder.path, { force });
        }),
      );
      return { ok: true, byPath };
    },
    projectGitInfo: async (id: unknown, how?: unknown) => {
      const patient = isRecord(how) && how['patient'] === true;
      keepProjectHgignore(db, String(id));
      const repositories = await readRepositories(hgFolders(db, String(id)), { projectLabel: PROJECT_REPO_LABEL, read: hg.snapshot, patient, tool: 'hg' });
      // `git: true` keeps the History from offering git init in a Mercurial tab.
      return { ok: true, repositories, projectFolder: { path: db.getProject(String(id))?.root, git: true } };
    },
    initProjectGit: () => ({ ok: false, error: "This is the Mercurial tab: git init is in the project's menu" }),
  };
}

/** The calls of the Changes list. */
function changesCalls(db: HgDb) {
  return {
    projectGitDiff: onFolder(db, async (dir, file, side) => {
      if (side !== 'unstaged' && side !== 'staged') return { ok: true, ...(await hg.fileDiff(dir, String(file))) };
      const answer: Record<string, unknown> = { ok: true, ...(await hg.sideDiff(dir, String(file), side)) };
      // What the line staging of Git reads: Mercurial has none.
      delete answer['change'];
      return answer;
    }),
    stageProjectGitFiles: onFolder(db, async (dir, paths, stage) => {
      await hg.stageFiles(dir, pathList(paths), !!stage);
      return { ok: true };
    }),
    projectGitCommitMessage: onFolder(db, async (dir) => {
      const result = generateCommitMessage(await hg.readStagedChanges(dir));
      return result ? { ok: true, empty: false, ...result } : { ok: true, empty: true };
    }),
    stageProjectGitLines: onFolder(db, async (dir) => {
      // Mercurial always refuses, and says why.
      return hg.stageLines(dir, '', 'unstaged', '', []).catch((err: unknown) => ({ ok: false, error: messageOf(err) }));
    }),
    discardProjectGitFiles: onFolder(db, async (dir, paths, how) => {
      const trash = fieldsOf(how)['trash'];
      return { ok: true, ...(await hg.discardFiles(dir, pathList(paths), isTrash(trash) ? { trash } : {})) };
    }),
    ignoreProjectGitPaths: onFolder(db, async (dir, paths, how) => ({ ok: true, ...(await hg.ignorePaths(dir, pathList(paths) ?? [], { untrack: !!fieldsOf(how)['untrack'] })) })),
    readProjectGitEditFile: onFolder(db, async (dir, file) => ({ ok: true, ...(await hg.readEditableFile(dir, String(file))) })),
    saveProjectGitEditFile: onFolder(db, (dir, edit) => {
      const { filePath, content, version } = fieldsOf(edit);
      return hg.saveEditedFile(dir, String(filePath), content, isText(version) && version ? version : undefined);
    }),
  };
}

/** The Mercurial side of the Git tab's IPC. */
function createHgProjects({ db, send, graph }: HgProjectsDeps): VcsSide {
  return { ...projectCalls(db), ...changesCalls(db), ...hgGraphCalls({ onFolder: (call) => onFolder(db, call), send, graph }) };
}

export { createHgProjects };
