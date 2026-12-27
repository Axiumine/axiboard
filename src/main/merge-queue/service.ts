// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The merge queue of the projects: which have it on, what each sees of it (merge-queue-changed when that changes),
// and what can be done with it.

import { messageOf } from '../../common/unknown-values';
import { changesConfig } from './config-guard';
import { QueueError, queueUnsupportedReason } from './engine';
import type { FactoryQueue, QueueEvent } from './engine';
import { RepoQueue } from './repo-queue';
import type { RepoQueueDeps, RepoView } from './repo-queue';
import { repositoryOf } from './repositories';
import { forgetSettings, readSettings } from './settings';
import type { QueueSettings } from './settings';
import { activate, choices, deactivate, sharing } from './switching';
import type { Activation, ActivationRequest, Sharer, SwitchingDeps } from './switching';
import { updateFromTarget } from './update';
import type { Update } from './update';

const CHANGES_CONFIG = 'This commit changes .mq.toml, which says how the queue checks and lands: it does not go through the queue.';

export interface ServiceDeps extends SwitchingDeps, Omit<RepoQueueDeps, 'event' | 'store' | 'git' | 'delays' | 'resyncMs'> {
  /** The drain's waits after a failure; its own when left out. */
  delays?: readonly number[];
  resyncMs?: number;
  warn: (message: string) => void;
  /** Ends at once the programs still running: the app is quitting. */
  endPrograms: () => void;
  intervalMs?: number;
  /** A repository is followed from now on: what happened to it while it was not is looked at. */
  followed?: (repository: string) => void;
  /** Every queue was looked at: time passes and sessions close without a change in them. */
  looked?: () => void;
  /** No project has the queue of a repository on any more: these commits, which waited, will not land. */
  turnedOff?: (projectId: string, entryIds: string[]) => void;
}

export type QueueListener = (projectIds: string[], repository: string, event: QueueEvent) => void;

export type ProjectQueue = Omit<QueueSettings, 'written' | 'target'> & Partial<RepoView> & { unsupported: string | null };

const INTERVAL_MS = 2000;
const GONE = 'This repository is not there any more.';

export class MergeQueueService {
  readonly #deps: ServiceDeps;
  /** By main checkout. */
  readonly #queues = new Map<string, RepoQueue>();
  /** The repositories with the queue on that are not found. */
  readonly #gone = new Set<string>();
  readonly #listeners: QueueListener[] = [];
  #timer: ReturnType<typeof setInterval> | null = null;
  /** The look in progress: two at once would follow a repository twice, and drain it twice. */
  #looking: Promise<void> | null = null;
  #stopped = false;

  constructor(deps: ServiceDeps) {
    this.#deps = deps;
  }

  start(): void {
    if (this.#timer || queueUnsupportedReason(this.#deps.platform)) return;
    this.#stopped = false;
    const look = (): void => {
      this.tick().catch((err: unknown) => this.#deps.warn(messageOf(err)));
    };
    this.#timer = setInterval(look, this.#deps.intervalMs ?? INTERVAL_MS);
    this.#timer.unref();
    look();
  }

  stop(): void {
    this.#stopped = true;
    if (this.#timer) clearInterval(this.#timer);
    this.#timer = null;
    for (const queue of this.#queues.values()) queue.stop();
    this.#queues.clear();
    this.#gone.clear();
    this.#deps.endPrograms();
  }

  /** Follows the repositories of the projects that have the queue on, and looks at each. */
  tick(): Promise<void> {
    this.#looking ??= this.#look().finally(() => {
      this.#looking = null;
    });
    return this.#looking;
  }

  async #look(): Promise<void> {
    const wanted = this.#wanted();
    this.#unfollow(wanted);
    await Promise.all(
      [...wanted].map(async ([root, projectIds]) => {
        const queue = this.#queues.get(root) ?? (await this.#follow(root));
        if (!queue) {
          this.#lose(root, projectIds);
          return;
        }
        this.#gone.delete(root);
        queue.projectIds = projectIds;
        await queue.tick();
      }),
    );
    if (!this.#stopped) this.#deps.looked?.();
  }

  onEvent(listener: QueueListener): void {
    this.#listeners.push(listener);
  }

  view(projectId: string): ProjectQueue {
    const { enabled, repository, landing, strategy, engine } = readSettings(this.#deps.store, projectId);
    const queue = enabled && repository ? this.#queues.get(repository)?.view() : undefined;
    const gone = enabled && repository && this.#gone.has(repository) ? { problem: GONE } : {};
    const own = engine ? { engine } : {};
    return { enabled, repository, landing, strategy, ...own, unsupported: queueUnsupportedReason(this.#deps.platform), ...gone, ...queue };
  }

  /** What the software factory asks of the queues: the engine, and the queue of a project for a folder. */
  factoryQueue(): FactoryQueue {
    const { engine, git, store } = this.#deps;
    return {
      engine: {
        ...engine,
        submit: async (folder, request) => {
          const { targetBranch } = await engine.status(folder);
          // Left in the queue, it would keep everything else from being verified.
          if (await changesConfig(git, folder, targetBranch, 'HEAD')) throw new QueueError('refused', CHANGES_CONFIG);
          return engine.submit(folder, request);
        },
      },
      of: async (projectId, folder) => {
        const { enabled, repository, target, strategy } = readSettings(store, projectId);
        const root = (await repositoryOf(git, folder))?.root ?? null;
        if (!enabled || root !== repository) return null;
        const { drain, problem } = this.view(projectId);
        return { target, strategy, gaveUp: drain === 'stopped' ? String(problem) : null };
      },
    };
  }

  repositories(projectId: string): Promise<string[]> {
    return choices(this.#deps, projectId);
  }

  /** A queue that was followed with the old settings goes, with its drain, before and after they are written. */
  async activate(projectId: string, request?: ActivationRequest): Promise<Activation> {
    this.#drop(readSettings(this.#deps.store, projectId).repository);
    this.#drop(request?.repository);
    const result = await activate(this.#deps, projectId, request);
    if (!result.ok) {
      this.#changed(projectId);
      return result;
    }
    this.#drop(result.repository);
    // The projects that share the repository have the new choice too.
    this.#wanted().forEach((ids, root) => {
      if (root === result.repository) for (const id of ids) this.#changed(id);
    });
    return result;
  }

  /** The other projects that have the queue on for that repository. */
  sharing(projectId: string, repository: string): Sharer[] {
    return sharing(this.#deps, projectId, repository);
  }

  async deactivate(projectId: string): Promise<void> {
    await this.#turnOff(projectId);
    this.#changed(projectId);
  }

  /** A deleted project takes back what it wrote, and its settings go. */
  async projectDeleted(projectId: string): Promise<void> {
    await this.#turnOff(projectId);
    forgetSettings(this.#deps.store, projectId);
  }

  async pause(projectId: string): Promise<void> {
    await this.#act(projectId, (root) => this.#deps.engine.pause(root));
  }

  async resume(projectId: string): Promise<void> {
    await this.#act(projectId, (root) => this.#deps.engine.resume(root));
  }

  async cancel(projectId: string, entryId: string): Promise<void> {
    await this.#act(projectId, (root) => this.#deps.engine.cancel(root, entryId));
  }

  async retry(projectId: string, entryId: string): Promise<void> {
    await this.#act(projectId, (root) => this.#deps.engine.retry(root, entryId));
  }

  /** Starts the push of what was verified and waits for approval: `shown` are the entries the user said yes to. */
  async approve(projectId: string, shown: readonly string[]): Promise<void> {
    await this.#queueOf(projectId).approve(shown);
  }

  /** Merges the target branch into a session's worktree. */
  update(folder: string): Promise<Update> {
    return updateFromTarget(this.#deps.engine, this.#deps.git, folder);
  }

  async #turnOff(projectId: string): Promise<void> {
    const { enabled, repository, status } = this.view(projectId);
    const waiting = status?.entries.filter((entry) => entry.state === 'queued' || entry.state === 'verifying').map((entry) => entry.id) ?? [];
    await deactivate(this.#deps, projectId);
    const wanted = this.#wanted();
    this.#unfollow(wanted);
    if (enabled && repository && waiting.length && !wanted.has(repository)) this.#deps.turnedOff?.(projectId, waiting);
  }

  /** Stops the queues no project wants any more. */
  #unfollow(wanted: Map<string, string[]>): void {
    for (const root of this.#queues.keys()) if (!wanted.has(root)) this.#drop(root);
    for (const root of this.#gone) if (!wanted.has(root)) this.#gone.delete(root);
  }

  #drop(root: string | null | undefined): void {
    if (!root) return;
    this.#queues.get(root)?.stop();
    this.#queues.delete(root);
  }

  /** Says once that a repository is not found; it is looked for again at every look. */
  #lose(root: string, projectIds: string[]): void {
    if (this.#stopped || this.#gone.has(root)) return;
    this.#gone.add(root);
    for (const id of projectIds) this.#changed(id);
  }

  #queueOf(projectId: string): RepoQueue {
    const { enabled, repository } = readSettings(this.#deps.store, projectId);
    const queue = enabled && repository ? this.#queues.get(repository) : undefined;
    if (!queue) throw new QueueError('not-configured', 'The merge queue of this project is not on.');
    return queue;
  }

  async #act(projectId: string, action: (root: string) => Promise<unknown>): Promise<void> {
    const queue = this.#queueOf(projectId);
    await action(queue.repository.root);
    queue.drain.reset();
    queue.forget();
    await queue.tick();
  }

  #changed(projectId: string): void {
    this.#deps.emit(projectId);
  }

  /** The projects with the queue on, by repository. */
  #wanted(): Map<string, string[]> {
    const wanted = new Map<string, string[]>();
    for (const { id } of this.#deps.projects()) {
      const { enabled, repository } = readSettings(this.#deps.store, id);
      if (!enabled || !repository) continue;
      wanted.set(repository, [...(wanted.get(repository) ?? []), id]);
    }
    return wanted;
  }

  async #follow(root: string): Promise<RepoQueue | null> {
    const repository = await repositoryOf(this.#deps.git, root);
    // The app may have begun to quit meanwhile.
    if (!repository || this.#stopped) return null;
    const { engine, git, store, emit, delays, resyncMs } = this.#deps;
    const event: RepoQueueDeps['event'] = (projectIds, folder, happened) => {
      for (const listener of this.#listeners) {
        try {
          listener(projectIds, folder, happened);
        } catch (err) {
          this.#deps.warn(messageOf(err));
        }
      }
    };
    const queue = new RepoQueue({ engine, git, store, emit, event, delays, resyncMs }, repository);
    this.#queues.set(root, queue);
    this.#deps.followed?.(root);
    return queue;
  }
}
