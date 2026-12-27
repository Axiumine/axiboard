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
// instead of starting a second one, so a dead drive does not collect processes.
//
// A large repository may need longer every time. How long its last read took is
// remembered, and the window, which can wait, then gives it twice that: it is
// late once, and is read as any other from then on. One that stops answering
// has OVERVIEW_WAIT_MS again.

import { fieldsOf, messageOf } from '../common/unknown-values';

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
  /** The one who asks can wait longer than `waitMs` for a repository known to need it: the window, not a phone. */
  patient?: boolean;
  /** The program an error names, when it is not git. */
  tool?: string;
}

interface Reading {
  /** Its place among the reads of its folder. */
  order: number;
  answer: Promise<object>;
}

/** What is known of a folder's reads. */
interface Reads {
  started: number;
  /** The order of the latest one that answered. */
  answered: number;
  /** How long that one took; 0 while none did, or once the folder was given its time and did not answer. */
  tookMs: number;
  /** One that was not over in time, while it goes on. */
  late: Reading | null;
}

const readsOf = new Map<string, Reads>();

function readsIn(dir: string): Reads {
  const reads = readsOf.get(dir) ?? { started: 0, answered: 0, tookMs: 0, late: null };
  readsOf.set(dir, reads);
  return reads;
}

function startReading(reads: Reads, dir: string, read: Reader): Reading {
  const startedAt = performance.now();
  const reading: Reading = { order: ++reads.started, answer: read(dir) };
  reading.answer.then(
    () => {
      if (reading.order < reads.answered) return;
      reads.answered = reading.order;
      reads.tookMs = performance.now() - startedAt;
      // The folder answers: an older read that still hangs is nobody's to wait for.
      if (reads.late && reads.late.order <= reading.order) reads.late = null;
    },
    () => {
      if (reads.late === reading) reads.late = null;
    },
  );
  return reading;
}

/** The answer of `read` for `dir`, or a rejection once its time has passed without one. */
function answerInTime(dir: string, { read, waitMs = OVERVIEW_WAIT_MS, patient = false, tool = 'git' }: OverviewOptions): Promise<object> {
  const reads = readsIn(dir);
  const needed = reads.tookMs * 2;
  const wait = patient ? Math.max(waitMs, needed) : waitMs;
  // One that answers, if slowly, is read anew for who can wait: a read already under way may be from before a change.
  const reading = (patient && needed ? null : reads.late) ?? startReading(reads, dir, read);
  let timer: NodeJS.Timeout | undefined;
  const overdue = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => {
      if (reading.order > reads.answered) reads.late = reading;
      if (wait >= needed) reads.tookMs = 0;
      reject(new Error(`${tool} did not answer within ${Math.max(1, Math.round(wait / 1000))} s`));
    }, wait);
  });
  return Promise.race([reading.answer, overdue]).finally(() => clearTimeout(timer));
}

/**
 * What stands for a repository that was not read. A phone from before `error`
 * reads the other fields: it shows the branch as "unavailable" and no changes.
 */
function notRead(err: unknown): object {
  return {
    git: true,
    error: fieldsOf(err).message ? messageOf(err) : String(err),
    branch: 'unavailable',
    detached: false,
    head: '',
    dirty: false,
    ahead: null,
    behind: null,
    operation: null,
    changes: [],
    stats: { insertions: 0, deletions: 0 },
    commits: [],
  };
}

/** One entry of `repositories` per folder, in the folders' order. */
function readRepositories(folders: readonly OverviewFolder[], options: OverviewOptions) {
  return Promise.all(
    folders.map(async (folder) => ({
      path: folder.path,
      mode: folder.mode || 'in-place',
      sourcePath: folder.sourcePath || null,
      ...(folder.project ? { project: true, label: options.projectLabel } : {}),
      ...(await answerInTime(folder.path, options).catch(notRead)),
    })),
  );
}

export { OVERVIEW_WAIT_MS, readRepositories };
