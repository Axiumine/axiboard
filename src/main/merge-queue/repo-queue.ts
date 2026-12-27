// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The queue of one repository as the app follows it, however many projects share it: its files are looked at, and only
// when they change the queue is asked. New events are given once, what has landed is brought into the main checkout,
// and the drain is kept going.

import fs from 'fs';
import path from 'path';
import { messageOf } from '../../common/unknown-values';
import { configChange } from './config-guard';
import { Drain } from './drain';
import type { DrainState } from './drain';
import { QueueError } from './engine';
import type { QueueEngine, QueueEvent, QueueStatus } from './engine';
import { newest, newEvents } from './events';
import type { Repository } from './repositories';
import { catchUpRoot, syncRoot } from './root-sync';
import type { RootState } from './root-sync';
import { readCursor, readSettings, saveCursor } from './settings';
import type { SettingsStore } from './settings';
import type { RunGit } from './worktree-git';

export interface RepoQueueDeps {
  engine: QueueEngine;
  git: RunGit;
  store: SettingsStore;
  emit: (projectId: string) => void;
  /** A new event of the queue, once, with the projects of the repository. */
  event: (projectIds: string[], repository: string, event: QueueEvent) => void;
  delays: readonly number[] | undefined;
  /** How long until a main folder that was not updated is tried again. */
  resyncMs: number | undefined;
}

export interface RepoView {
  status: QueueStatus | null;
  drain: DrainState;
  /** Why the queue could not be read, or why the last drain failed. */
  problem: string | null;
  mainFolder: RootState | null;
}

const RESYNC_MS = 30_000;

/** git-mq's files, for an engine that declares none. */
const WATCHED = ['mq/state.json', 'mq/events.jsonl', 'mq/paused'];

/** The time and size of the files the queue writes when something happens. */
function fingerprint(commonDir: string, files: readonly string[]): string {
  return files
    .map((name) => {
      try {
        const { mtimeMs, size } = fs.statSync(path.join(commonDir, name));
        return `${mtimeMs}:${size}`;
      } catch {
        return '-';
      }
    })
    .join(' ');
}

export class RepoQueue {
  readonly repository: Repository;
  projectIds: string[] = [];
  readonly drain: Drain;
  readonly #deps: RepoQueueDeps;
  #status: QueueStatus | null = null;
  /** Why a waiting commit keeps anything from being verified. */
  #held: string | null = null;
  #problem: string | null = null;
  #mainFolder: RootState | null = null;
  #syncedAt = 0;
  #seen: string | null = null;
  #said = new Map<string, string>();
  #looking = false;
  /** Counts what made the last read stale, one that comes during a read too. */
  #changes = 0;
  #stopped = false;

  constructor(deps: RepoQueueDeps, repository: Repository) {
    this.#deps = deps;
    this.repository = repository;
    const changed = (): void => {
      this.forget();
      this.#publish();
    };
    this.drain = new Drain({ engine: deps.engine, folder: repository.root, changed, delays: deps.delays });
  }

  view(): RepoView {
    const problem = this.#blocked(this.#status) ?? this.#problem ?? this.drain.error;
    return { status: this.#status, drain: this.drain.state, problem, mainFolder: this.#mainFolder };
  }

  /**
   * Pushes the batch that waits for approval, when nothing waits beyond the entries the user was shown. It returns as
   * the drain starts: the checks run again, and the view follows them.
   */
  async approve(shown: readonly string[]): Promise<void> {
    const blocked = this.#blocked(this.#status);
    if (blocked) throw new QueueError('refused', blocked);
    const { entries } = await this.#deps.engine.status(this.repository.root);
    if (entries.some((entry) => (entry.state === 'queued' || entry.state === 'verifying') && !shown.includes(entry.id))) {
      this.forget();
      throw new QueueError('refused', 'More commits are waiting than you were shown. Look at them, then approve again.');
    }
    // It never rejects: a failure is the drain's to say.
    void this.drain.approve();
  }

  /** One look: cheap when nothing changed. */
  async tick(): Promise<void> {
    if (this.#looking || this.#stopped) return;
    this.#looking = true;
    try {
      const now = fingerprint(this.repository.commonDir, this.#deps.engine.watched ?? WATCHED);
      if (now !== this.#seen) await this.#read(now);
      else await this.#retrySync();
      // A status read before the last drain ended would start one for nothing.
      // A drain that is stopped starts nothing.
      if (this.#status && this.#seen !== null && !this.#blocked(this.#status)) this.drain.consider(this.#status);
      this.#publish();
    } finally {
      this.#looking = false;
    }
  }

  /** Reads the queue again at the next look. */
  forget(): void {
    this.#changes += 1;
    this.#seen = null;
  }

  stop(): void {
    this.#stopped = true;
    this.drain.stop();
  }

  async #read(now: string): Promise<void> {
    const { engine } = this.#deps;
    const { root } = this.repository;
    const before = this.#changes;
    try {
      const status = await engine.status(root);
      const landed = this.#deliver(await engine.events(root));
      if (!this.#elsewhere(status)) {
        if (landed || this.#leftBehind()) await this.#syncMain(status.targetBranch);
        else if (!this.#mainFolder) await this.#syncMain(status.targetBranch, catchUpRoot);
      }
      this.#held = await configChange(this.#deps.git, root, status);
      this.#status = status;
      this.#problem = null;
    } catch (err) {
      this.#problem = messageOf(err);
    }
    // A failure too waits for the files to change.
    if (this.#changes === before) this.#seen = now;
  }

  /** Why nothing is verified. */
  #blocked(status: QueueStatus | null): string | null {
    return this.#elsewhere(status) ?? this.#held;
  }

  /** Why nothing is done: the queue would land on another branch than the one it was set up for. */
  #elsewhere(status: QueueStatus | null): string | null {
    const chosen = this.projectIds.map((id) => readSettings(this.#deps.store, id).target).find((target) => target !== null);
    if (!status || !chosen || status.targetBranch === chosen) return null;
    return `The queue would land on ${status.targetBranch}, not on ${chosen}: nothing is verified. Turn the queue on again.`;
  }

  #leftBehind(): boolean {
    return this.#mainFolder !== null && this.#mainFolder.state !== 'synced';
  }

  async #syncMain(target: string, sync = syncRoot): Promise<void> {
    this.#mainFolder = await sync(this.#deps.git, this.repository.root, target);
    this.#syncedAt = Date.now();
  }

  /** A folder that was not updated can be cleaned without a change in the queue. */
  async #retrySync(): Promise<void> {
    if (!this.#leftBehind() || Date.now() - this.#syncedAt < (this.#deps.resyncMs ?? RESYNC_MS)) return;
    if (this.#status && !this.#elsewhere(this.#status)) await this.#syncMain(this.#status.targetBranch);
  }

  /** Gives the events not given yet; says whether something landed among them. */
  #deliver(events: QueueEvent[]): boolean {
    const { store } = this.#deps;
    const { fresh, cursor } = newEvents(events, newest(this.projectIds.map((id) => readCursor(store, id))));
    for (const event of fresh) this.#deps.event(this.projectIds, this.repository.root, event);
    for (const id of this.projectIds) saveCursor(store, id, cursor);
    return fresh.some((event) => event.kind === 'landed');
  }

  /** Tells each project whose view is not what it was told last. */
  #publish(): void {
    if (this.#stopped) return;
    const view = JSON.stringify(this.view());
    for (const id of this.projectIds) {
      if (this.#said.get(id) === view) continue;
      this.#said.set(id, view);
      this.#deps.emit(id);
    }
  }
}
