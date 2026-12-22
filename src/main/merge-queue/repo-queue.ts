// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The queue of one repository as the app follows it, however many projects share it: its files are looked at, and only
// when they change the queue is asked. New events are given once, what has landed is brought into the main checkout,
// and the drain is kept going.

import fs from 'fs';
import path from 'path';
import { messageOf } from '../../common/unknown-values';
import { Drain } from './drain';
import type { DrainState } from './drain';
import type { QueueEngine, QueueEvent, QueueStatus } from './engine';
import { newest, newEvents } from './events';
import type { Repository } from './repositories';
import { syncRoot } from './root-sync';
import type { RootState } from './root-sync';
import { readCursor, saveCursor } from './settings';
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
}

export interface RepoView {
  status: QueueStatus | null;
  drain: DrainState;
  /** Why the queue could not be read, or why the last drain failed. */
  problem: string | null;
  mainFolder: RootState | null;
}

/** The time and size of the files the queue writes when something happens. */
function fingerprint(commonDir: string): string {
  return ['state.json', 'events.jsonl', 'paused'].map((name) => {
    try {
      const { mtimeMs, size } = fs.statSync(path.join(commonDir, 'mq', name));
      return `${mtimeMs}:${size}`;
    } catch {
      return '-';
    }
  }).join(' ');
}

export class RepoQueue {
  readonly repository: Repository;
  projectIds: string[] = [];
  readonly drain: Drain;
  readonly #deps: RepoQueueDeps;
  #status: QueueStatus | null = null;
  #problem: string | null = null;
  #mainFolder: RootState | null = null;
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
    return { status: this.#status, drain: this.drain.state, problem: this.#problem ?? this.drain.error, mainFolder: this.#mainFolder };
  }

  /** One look: cheap when nothing changed. */
  async tick(): Promise<void> {
    if (this.#looking || this.#stopped) return;
    this.#looking = true;
    try {
      const now = fingerprint(this.repository.commonDir);
      if (now !== this.#seen) await this.#read(now);
      // A status read before the last drain ended would start one for nothing.
      // A drain that is stopped starts nothing.
      if (this.#status && this.#seen !== null) this.drain.consider(this.#status);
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
      if (landed || (this.#mainFolder && this.#mainFolder.state !== 'synced')) {
        this.#mainFolder = await syncRoot(this.#deps.git, root, status.targetBranch);
      }
      this.#status = status;
      this.#problem = null;
    } catch (err) {
      this.#problem = messageOf(err);
    }
    // A failure too waits for the files to change.
    if (this.#changes === before) this.#seen = now;
  }

  /** Gives the events not given yet; says whether something landed among them. */
  #deliver(events: QueueEvent[]): boolean {
    const { store } = this.#deps;
    const { fresh, cursor } = newEvents(events, newest(this.projectIds.map(id => readCursor(store, id))));
    for (const event of fresh) this.#deps.event(this.projectIds, this.repository.root, event);
    for (const id of this.projectIds) saveCursor(store, id, cursor);
    return fresh.some(event => event.kind === 'landed');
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
