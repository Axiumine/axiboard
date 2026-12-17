// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// git-overview.ts — the repositories of get-project-git-info, each read by
// itself: one whose read fails, or does not end in OVERVIEW_WAIT_MS, gets an
// entry that says so, and the others are shown as usual.
//
// The wait is under the 20 s a phone gives a request (companion's client.ts):
// past that the phone drops the whole answer. Git's own limits (git-exec.ts)
// are longer and stay: a late read goes on until it ends or one of them ends
// it, and whoever asks for the same folder meanwhile waits for that read
// instead of starting a second one. So trying again gets what a large
// repository takes long to say, and a dead drive does not collect processes.

/** How long the overview waits for one repository. */
const OVERVIEW_WAIT_MS = 15_000;

/** A folder of the Git tab, as projects.ts lists them (projectGitFolders). */
interface OverviewFolder {
  path: string;
  mode?: string | null;
  sourcePath?: string | null;
  /** The project folder, a repository of its own. */
  project?: boolean;
}

type Reader = (dir: string) => Promise<object>;

interface OverviewOptions {
  /** What the project folder's tab says. */
  projectLabel: string;
  /** git.ts's snapshot. */
  read: Reader;
  waitMs?: number;
}

/** The reads that were not over in time, by folder, while they go on. */
const late = new Map<string, Promise<object>>();

/** The answer of `read` for `dir`, or a rejection once `waitMs` have passed without one. */
function answerInTime(dir: string, read: Reader, waitMs: number): Promise<object> {
  const reading = late.get(dir) ?? read(dir);
  let timer: NodeJS.Timeout | undefined;
  const overdue = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => {
      late.set(dir, reading);
      reject(new Error(`git did not answer within ${Math.max(1, Math.round(waitMs / 1000))} s`));
    }, waitMs);
  });
  const forget = (): void => { if (late.get(dir) === reading) late.delete(dir); };
  void reading.then(forget, forget);
  return Promise.race([reading, overdue]).finally(() => clearTimeout(timer));
}

/**
 * What stands for a repository that was not read. A phone from before `error`
 * reads the other fields: it shows the branch as "unavailable" and no changes.
 */
function notRead(err: unknown): object {
  return {
    git: true, error: (err as Error | null)?.message || String(err),
    branch: 'unavailable', detached: false, head: '', dirty: false, ahead: null, behind: null, operation: null,
    changes: [], stats: { insertions: 0, deletions: 0 }, commits: [],
  };
}

/** One entry of `repositories` per folder, in the folders' order. */
function readRepositories(folders: readonly OverviewFolder[], { projectLabel, read, waitMs = OVERVIEW_WAIT_MS }: OverviewOptions) {
  return Promise.all(folders.map(async (folder) => ({
    path: folder.path,
    mode: folder.mode || 'in-place',
    sourcePath: folder.sourcePath || null,
    ...(folder.project ? { project: true, label: projectLabel } : {}),
    ...(await answerInTime(folder.path, read, waitMs).catch(notRead)),
  })));
}

export { OVERVIEW_WAIT_MS, readRepositories };
