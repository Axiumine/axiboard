// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Run in background of the Installers tab: the install prompt (common/installers/
// prompt.ts) given to a CLI run once and out of sight, under the user's own
// sign-in and through their login shell, as the prompt improver runs one
// (prompt-improver.ts). Unlike the improver's, this run uses its tools, and
// nobody can answer it: every permission is given from the start, so the window
// asks before it begins. No session is left in the lists.
//
// One install runs at a time, the others wait: two would write the same
// settings of a CLI. How each ended is kept (store.ts) until its next run.
import { randomUUID } from 'node:crypto';
import { readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import type { Installer } from '../../common/installers/model';
import { backgroundPrompt, cliName, engineFor, readResult } from '../../common/installers/prompt';
import type { InstallerCli, InstallResult } from '../../common/installers/prompt';
import type { InstallerRun } from '../../common/installers/state';
import type { ShellResult } from '../shell-run';
import { failureMessage, opencodeCleanupSpec, parseClaude, parseCodex, parseOpencode } from '../prompt-improver-runners';
import type { Parsed, RunSpec } from '../prompt-improver-runners';
import type { InstallerRunnerDeps, InstallerRunnerLike, RunPlace, Started } from './types';
import { saidBy } from '../../common/unknown-values';

const MINUTE_MS = 60 * 1000;
const CLEANUP_TIMEOUT_MS = 20 * 1000;
const MAX_SUMMARY = 8000;
const PAGE = 'Installers';

/** One install, from when it is asked for to its end. */
interface Job {
  installer: Installer;
  sessionId: string;
  /** What is known of it; null until it is in line. */
  run: InstallerRun | null;
  cancelled: boolean;
  kill: () => void;
}

/** How a CLI is run, and how its answer is read. `id` is this run's own: Codex's file, OpenCode's session. */
interface Cli {
  spec: (id: string) => RunSpec;
  read: (result: ShellResult, id: string) => Parsed;
}

/** Asked again after a wait: it may have been cancelled meanwhile. */
const wasCancelled = (job: Job): boolean => job.cancelled;

function textOf(file: string): string {
  try {
    return readFileSync(file, 'utf8');
  } catch {
    return '';
  }
}

const CLIS: Record<InstallerCli, Cli> = {
  claude: {
    spec: () => ({ cli: 'claude', binary: 'claude', args: ['-p', '--output-format', 'json', '--no-session-persistence', '--dangerously-skip-permissions'], env: {} }),
    read: parseClaude,
  },
  codex: {
    spec: (file) => ({
      cli: 'codex',
      binary: 'codex',
      args: ['exec', '--ephemeral', '--skip-git-repo-check', '--dangerously-bypass-approvals-and-sandbox', '-o', file, '-'],
      // Not a session the app launched (harnesses/codex.ts), as the improver's.
      env: { CODEX_INTERNAL_ORIGINATOR_OVERRIDE: 'axiboard_installer' },
    }),
    read: (result, file) => parseCodex({ ...result, fileText: textOf(file) }),
  },
  opencode: {
    spec: (session) => ({ cli: 'opencode', binary: 'opencode', args: ['run', '--session', session, '--format', 'json', '--auto'], env: {} }),
    read: (result) => parseOpencode(result, { last: true }),
  },
};

/** How a finished run went, in the agent's words or in what went wrong. */
function resultOf(cli: InstallerCli, result: ShellResult, id: string, minutes: number): InstallResult {
  const label = cliName(cli);
  if (result.timedOut) {
    return { status: 'failed', summary: `${label} took longer than ${minutes} minutes and was stopped. You can raise the limit in Settings → ${PAGE}.` };
  }
  const failure = failureMessage(cli, { ...result, page: PAGE });
  if (failure) return { status: 'failed', summary: failure };
  const answer = CLIS[cli].read(result, id);
  return answer.error === undefined ? readResult(answer.text) : { status: 'failed', summary: `${label}: ${answer.error}` };
}

class InstallerRunner implements InstallerRunnerLike {
  readonly #deps: InstallerRunnerDeps;
  readonly #now: () => number;
  /** The installs asked for and not ended, by the entry's id. */
  readonly #jobs = new Map<string, Job>();
  #last: Promise<void> = Promise.resolve();
  #isOver = false;

  constructor(deps: InstallerRunnerDeps) {
    this.#deps = deps;
    this.#now = deps.now ?? Date.now;
  }

  /** Puts an entry in line to be installed, for the session `sessionId` and its CLI (or the one chosen in Settings). */
  async start(id: string, { sessionId, cli: runtime }: { sessionId: string; cli: string }): Promise<Started> {
    const installer = this.#deps.store.list().find((entry) => entry.id === id);
    if (!installer) return { ok: false, error: 'This entry is not in the list any more.' };
    if (this.#jobs.has(id)) return { ok: false, error: 'This is being installed already.' };
    const cli = engineFor(this.#deps.settings(), runtime);
    if (!this.#deps.isCliEnabled(cli)) return { ok: false, error: `${cliName(cli)} is turned off in Settings → CLIs & sessions.` };
    const job: Job = { installer, sessionId, run: null, cancelled: false, kill: () => {} };
    this.#jobs.set(id, job);
    try {
      const place = await this.#deps.contextOf(sessionId, cli);
      if (wasCancelled(job)) return { ok: false, error: 'Cancelled.' };
      this.#keep(job, { status: 'waiting', cli, folder: place.projectPath, summary: '', startedAt: this.#now(), endedAt: null });
      this.#last = this.#last
        .then(() => this.#install(job, cli, place))
        .catch((err: unknown) => {
          this.#deps.log.warn('[installers]', err);
        });
      return { ok: true };
    } catch (err) {
      this.#jobs.delete(id);
      return { ok: false, error: saidBy(err) };
    }
  }

  /** Stops an install, or takes it out of the line; false when there is none. */
  cancel(id: string): boolean {
    const job = this.#jobs.get(id);
    if (!job) return false;
    job.cancelled = true;
    if (!job.run) this.#jobs.delete(id);
    else if (job.run.status === 'waiting') this.#end(job, { ...job.run, status: 'cancelled' });
    else job.kill();
    return true;
  }

  /** The app quits: the one that runs is stopped. What is kept of it says at the next start that it was interrupted. */
  stopAll(): void {
    this.#isOver = true;
    for (const job of this.#jobs.values()) {
      job.cancelled = true;
      job.kill();
    }
  }

  async #install(job: Job, cli: InstallerCli, place: RunPlace): Promise<void> {
    if (wasCancelled(job)) return;
    const settings = this.#deps.settings();
    const run: InstallerRun = { status: 'running', cli, folder: place.projectPath, summary: '', startedAt: this.#now(), endedAt: null };
    this.#keep(job, run);
    const id = this.#ownId(cli);
    const result = await this.#runCli(CLIS[cli].spec(id), place, {
      stdin: backgroundPrompt(job.installer, settings, cli),
      timeoutMs: settings.timeoutMin * MINUTE_MS,
      onKill: (kill) => {
        job.kill = kill;
      },
    });
    const { status, summary } = wasCancelled(job) ? { status: 'cancelled' as const, summary: '' } : resultOf(cli, result, id, settings.timeoutMin);
    this.#cleanUp(cli, id, place);
    this.#end(job, { ...run, status, summary: summary.slice(0, MAX_SUMMARY) });
  }

  #runCli(spec: RunSpec, { projectPath, env, launch }: RunPlace, rest: { stdin: string; timeoutMs: number; onKill?: (kill: () => void) => void }): Promise<ShellResult> {
    return this.#deps.run({ ...spec, ...rest, cwd: projectPath, env: { ...env, ...spec.env, NO_COLOR: '1' }, launch: launch ?? null });
  }

  /** What a run has of its own: the file Codex answers in, or OpenCode's session, kept out of the lists from the start. */
  #ownId(cli: InstallerCli): string {
    if (cli !== 'opencode') return join(this.#deps.tmpDir, `axiboard-installer-${randomUUID()}.txt`);
    const session = this.#deps.newOpencodeId();
    this.#deps.hideSession(session);
    return session;
  }

  /** The file or the session of a run goes. Not waited for: the install has ended. */
  #cleanUp(cli: InstallerCli, id: string, place: RunPlace): void {
    if (cli !== 'opencode') {
      rmSync(id, { force: true });
      return;
    }
    void this.#runCli(opencodeCleanupSpec(id), place, { stdin: '', timeoutMs: CLEANUP_TIMEOUT_MS }).then((result) => {
      if (result.code !== 0) this.#deps.log.warn(`[installers] opencode session delete ${id}: ${result.stderr}`);
    });
  }

  #end(job: Job, run: InstallerRun): void {
    this.#jobs.delete(job.installer.id);
    const ended = { ...run, endedAt: this.#now() };
    this.#keep(job, ended);
    if (!job.cancelled) this.#deps.ended(job.sessionId, job.installer, ended);
  }

  #keep(job: Job, run: InstallerRun): void {
    job.run = run;
    if (this.#isOver) return; // the database may be closed
    const { store, changed } = this.#deps;
    if (store.list().some(({ id }) => id === job.installer.id)) store.setRun(job.installer.id, run);
    changed();
  }
}

Object.assign(module, { exports: { InstallerRunner } }); // module.exports itself would be untyped (`any`)
