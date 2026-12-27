// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The pull requests of the sessions, put together from what the activity has:
// the indexing worker finds them in the transcripts (session-pull-requests.ts),
// GitHub is asked how they are (pull-request-states.ts), and the windows hear
// when something changed.
import type { SessionPullRequest } from '../../../shared/src/session-next-step';
import type { Sink } from '../broadcast';
import { fieldsOf } from '../../common/unknown-values';
import type { IpcMainLike, Wrappers } from '../ipc/handler-types';
import type { DbModule } from '../main-types';
import type { MaintenanceJob, MaintenanceResult } from '../maintenance/jobs';
import { LOOK_EVERY_MS, PullRequestStates } from '../pull-request-states';
import { graphql } from '../pull-requests';
import { SessionPullRequests } from '../session-pull-requests';

export interface SessionPullRequestsWiringDeps {
  db: Pick<DbModule, 'database' | 'getSetting' | 'setSetting'>;
  indexer: { maintain(job: MaintenanceJob): Promise<MaintenanceResult> };
  wrappers: Pick<Wrappers, 'guarded'>;
  emit: (channel: string, ...args: unknown[]) => void;
  addSink: (sink: Sink) => unknown;
  /** Left out, GitHub is asked through gh. */
  graphql?: typeof graphql;
}

const CHANGED = 'session-pull-requests-changed';
/** Whether the transcripts of before were read for their pull requests. */
const FOUND_KEY = 'sessionPullRequestsFound';
/** The start of the app comes first. */
export const FIRST_LOOK_MS = 25_000;
/** While the main window is hidden GitHub is asked this many times less. */
const HIDDEN_LOOKS = 10;

class PullRequestsOfSessions {
  readonly links: SessionPullRequests;
  readonly states: PullRequestStates;
  readonly #deps: SessionPullRequestsWiringDeps;
  /** What the windows have. */
  #told: string;
  #isVisible = true;
  #looks = 0;

  constructor(deps: SessionPullRequestsWiringDeps) {
    this.#deps = deps;
    this.links = new SessionPullRequests(deps.db.database);
    this.states = new PullRequestStates({
      links: this.links,
      graphql: deps.graphql ?? graphql,
      changed: () => {
        this.tell();
      },
    });
    this.#told = JSON.stringify(this.given());
  }

  /** None while the switch in Features is off. */
  given(): Record<string, SessionPullRequest[]> {
    return this.#isOn() ? this.links.all() : {};
  }

  /** Tells the windows when they would be given something else, and says whether they would. */
  tell(): boolean {
    const given = JSON.stringify(this.given());
    if (given === this.#told) return false;
    this.#told = given;
    this.#deps.emit(CHANGED);
    return true;
  }

  look(): void {
    this.#looks += 1;
    if (this.#isOn() && (this.#isVisible || this.#looks % HIDDEN_LOOKS === 0)) void this.states.look();
  }

  /** Reads the transcripts of before, once. */
  async findOld(): Promise<void> {
    const { db, indexer } = this.#deps;
    if (db.getSetting(FOUND_KEY)) return;
    const result = await indexer.maintain({ kind: 'find-pull-requests' });
    if (!('error' in result)) db.setSetting(FOUND_KEY, true);
  }

  hear(channel: string, [first, second]: unknown[]): void {
    if (channel === 'window-visibility') {
      const wasVisible = this.#isVisible;
      this.#isVisible = first === true;
      if (this.#isVisible && !wasVisible) this.look();
    } else if (channel === 'session-detected') {
      this.links.rekey(String(first), String(second));
      this.tell();
    } else if ((channel === 'projects-changed' || channel === 'global-settings-changed') && this.tell()) {
      this.look();
    }
  }

  #isOn(): boolean {
    return fieldsOf(this.#deps.db.getSetting('global')).sessionPullRequests !== false;
  }
}

const isText = (value: unknown): value is string => typeof value === 'string' && value !== '';

export function wireSessionPullRequests(ipcMain: IpcMainLike, deps: SessionPullRequestsWiringDeps): void {
  const {
    wrappers: { guarded },
    addSink,
  } = deps;
  const all = new PullRequestsOfSessions(deps);
  addSink((channel, args) => {
    all.hear(channel, args);
  });
  ipcMain.handle(
    'get-session-pull-requests',
    guarded(() => ({ bySession: all.given() })),
  );
  ipcMain.handle(
    'link-pull-request',
    guarded((sessionId: unknown, address: unknown) => (isText(sessionId) && isText(address) ? all.states.link(sessionId, address) : { error: 'Nothing to link.' })),
  );
  ipcMain.handle(
    'unlink-pull-request',
    guarded((sessionId: unknown, url: unknown) => {
      all.links.unlink(String(sessionId), String(url));
      all.tell();
      return { ok: true };
    }),
  );
  setTimeout(() => {
    void all.findOld().then(() => {
      all.tell();
      all.look();
    });
  }, FIRST_LOOK_MS).unref();
  setInterval(() => {
    all.look();
  }, LOOK_EVERY_MS).unref();
}
