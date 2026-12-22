// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The outcome of each commit a session sent, told to that session once: as a message of its squad from "queue", with a
// line that wakes it when it runs. What still waits for an outcome is kept in the settings, so a restart loses nothing
// and tells nothing twice.

import { messageOf } from '../../common/unknown-values';
import { wakeLine } from '../squad-delivery';
import type { QueueEngine, QueueEntry, QueueEvent, QueueStatus } from './engine';
import { landedMessage, rejectedMessage, turnedOffMessage, withdrawnMessage } from './outcome-text';
import type { Message } from './outcome-text';
import { addressOf } from './session-place';
import type { PlaceDeps } from './session-place';
import { forgetSent, readSent, readSettings, saveSent } from './settings';

export interface OutcomeDeps extends PlaceDeps {
  engine: QueueEngine;
  warn: (message: string) => void;
}

const SENDER = 'queue';

export class Outcomes {
  readonly #deps: OutcomeDeps;
  /** One look at a time: two at once would tell an outcome twice. */
  #last: Promise<void> = Promise.resolve();
  /** The entries a wait_for_landing answers for: no message while it does. */
  readonly #held = new Set<string>();

  constructor(deps: OutcomeDeps) {
    this.#deps = deps;
  }

  /** An entry a session sent, until its outcome is told. */
  expect(projectId: string, entryId: string, owner: string): void {
    saveSent(this.#deps.store, projectId, { ...readSent(this.#deps.store, projectId), [entryId]: owner });
  }

  /** The session knows already: nothing more is told. */
  forget(projectId: string, entryId: string): void {
    forgetSent(this.#deps.store, projectId, entryId);
  }

  /** Tells the senders of these entries that the queue was turned off under them. */
  turnedOff(projectId: string, entryIds: readonly string[]): Promise<void> {
    return this.#then(() => {
      for (const id of entryIds) this.#tell(projectId, id, turnedOffMessage(id));
      return Promise.resolve();
    });
  }

  /** Keeps back the message of an entry until the function it returns is called. */
  hold(entryId: string): () => void {
    this.#held.add(entryId);
    return () => { this.#held.delete(entryId); };
  }

  /** What the queue of a repository says happened. */
  onEvent(projectIds: string[], repository: string, event: QueueEvent): void {
    const { kind, entryId } = event;
    if (kind === 'landed' || kind === 'rejected' || kind === 'cancelled') void this.look(repository);
    else if (kind === 'retried' && entryId) void this.#then(() => this.#again(projectIds, repository, entryId));
  }

  /** Tells every outcome of the repository that is not told yet. */
  look(repository: string): Promise<void> {
    return this.#then(() => this.#tellAll(repository));
  }

  #then(work: () => Promise<void>): Promise<void> {
    this.#last = this.#last.then(work).catch((err: unknown) => this.#deps.warn(messageOf(err)));
    return this.#last;
  }

  /** A retried entry has a new outcome to tell. */
  async #again(projectIds: string[], repository: string, entryId: string): Promise<void> {
    const found = (await this.#deps.engine.status(repository)).entries.find(entry => entry.id === entryId);
    const owner = found?.submittedBy;
    const projectId = projectIds[0];
    if (projectId && owner && addressOf(owner)) this.expect(projectId, entryId, owner);
  }

  async #tellAll(repository: string): Promise<void> {
    const { store, projects, engine } = this.#deps;
    const waiting = projects().map(project => project.id)
      .filter(id => readSettings(store, id).repository === repository)
      .flatMap(projectId => Object.keys(readSent(store, projectId)).map(entryId => ({ projectId, entryId })));
    if (!waiting.length) return;
    const status = await engine.status(repository);
    for (const { projectId, entryId } of waiting) {
      const message = await this.#outcome(repository, status, entryId);
      if (message) this.#tell(projectId, entryId, message);
    }
  }

  /** Null while there is nothing to tell. */
  async #outcome(repository: string, status: QueueStatus, entryId: string): Promise<Message | null> {
    const entry = status.entries.find(one => one.id === entryId);
    if (!entry) return this.#gone(repository, status, entryId);
    if (entry.state === 'landed') return landedMessage(entry, status.targetBranch);
    if (entry.state !== 'rejected') return null;
    if (entry.reason === 'cancelled') return withdrawnMessage(entryId);
    const cards = await this.#deps.engine.failures(repository, { entryId });
    return rejectedMessage(entry, cards.at(0) ?? null);
  }

  /** An entry the queue no longer lists: its events say how it ended. */
  async #gone(repository: string, status: QueueStatus, entryId: string): Promise<Message | null> {
    const events = await this.#deps.engine.events(repository);
    const last = events.filter(event => event.entryId === entryId && (event.kind === 'landed' || event.kind === 'cancelled')).at(-1);
    if (last?.kind === 'cancelled') return withdrawnMessage(entryId);
    if (!last) return null;
    const entry = { id: entryId, name: entryId, title: null, landedCommit: last.commit } as QueueEntry;
    return landedMessage(entry, status.targetBranch);
  }

  /** Posted and struck off with nothing in between. */
  #tell(projectId: string, entryId: string, { subject, body }: Message): void {
    const { host, store } = this.#deps;
    const sent = new Map(Object.entries(readSent(store, projectId)));
    const address = addressOf(sent.get(entryId) ?? '');
    // A wait_for_landing may answer for it, or have answered meanwhile.
    if (!address || this.#held.has(entryId)) return;
    const { squadId, name } = address;
    const { number } = host.post({ squadId, from: SENDER, to: name, subject, body });
    this.forget(projectId, entryId);
    const member = host.squadMembers(squadId).find(one => one.squadName === name);
    if (member && host.hasTools(member.sessionId)) host.wake(member.sessionId, wakeLine(number, SENDER));
  }
}
