// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The activity of a project, for whoever shows it or asks about it: the Activity
// tab and the settings (ipc.ts), the sessions' tools (manage/activity-tools.ts),
// the history that can be downloaded (history.ts) and a paired phone
// (remote-activity.ts). What a project turned off is left out here, for all.
import { setImmediate as nextTurn } from 'node:timers/promises';
import type Database from 'better-sqlite3';
import type { ActivityOverview, ActivityPage, ActivityProgress, ActivityReview, ActivitySearch, ActivitySession, ActivitySettings, ActivitySignal, ActivityUse } from '../../../shared/src/activity-types';
import { createOwnership, type OwnershipDb } from './ownership';
import { present } from '../../common/present';
import { countActivity, type ActivityCounts, type CountAsk } from './counts';
import { ActivityQueries, TOP_COMMANDS, type KnownSession, type Range } from './queries';
import { TOLD_FIRST } from './signal-kinds';
import { createSignals, type FindSignals } from './signals';
import { ActivityStore, type SavedReview } from './store';

/** What is known of a session elsewhere: its name, which may have changed since it was read. */
interface SessionTitles {
  getMeta(sessionId: string): { name?: string | null } | null;
  getCachedSessionInfo(sessionId: string): { customTitle?: string | null; aiTitle?: string | null; summary?: string | null; projectPath?: string | null } | null;
}

export interface ActivityServiceDeps {
  database: Database.Database;
  db: OwnershipDb & SessionTitles;
  /** The todos of a project, the archived ones too; none when its plan cannot be read. */
  todosOf(projectId: string): { id: string; text: string; done: boolean }[];
  /** How the reading of the past goes, null when it is over. */
  progress(): ActivityProgress | null;
  /** Counts elsewhere than here, which has windows to answer (app/activity-wiring.ts); here when it is left out. */
  count?(ask: CountAsk): Promise<ActivityCounts>;
}

const LARGEST = 10;
const SESSIONS = 100;

/** What marks the todos a review proposed: it is asked to end each one with it. */
export const reviewMark = (id: string): string => `(review ${id})`;

/** The end of a range is the last moment asked for; without one it is open. */
export const rangeOf = (sessionIds: readonly string[], { since, until }: { since?: string; until?: string }): Range => ({
  sessionIds,
  ...(since !== undefined && { since }),
  ...(until !== undefined && { until }),
});

export class ActivityService {
  readonly store: ActivityStore;
  readonly queries: ActivityQueries;
  readonly signals: FindSignals;
  readonly #deps: ActivityServiceDeps;

  constructor(deps: ActivityServiceDeps) {
    this.#deps = deps;
    this.store = new ActivityStore(deps.database);
    this.queries = new ActivityQueries(deps.database);
    this.signals = createSignals(deps.database);
  }

  // --- Which sessions ---

  /** The sessions of a project that have something, with where they ran. */
  sessionsOf(projectId: string): KnownSession[] {
    const ownerOf = createOwnership(this.#deps.db);
    return this.queries.sessions().filter(({ sessionId, projectPath }) => ownerOf(sessionId, projectPath) === projectId);
  }

  /** The project of a session that has something, null when it is in none; undefined for a session with nothing. */
  projectOf(sessionId: string): string | null | undefined {
    const known = this.queries.sessions().find((session) => session.sessionId === sessionId);
    return known && createOwnership(this.#deps.db)(sessionId, known.projectPath);
  }

  /** Whether what a session does is kept: only when it is in a project. */
  isKept(sessionId: string): boolean {
    const { db } = this.#deps;
    return createOwnership(db)(sessionId, db.getCachedSessionInfo(sessionId)?.projectPath) !== null;
  }

  /** The title a session has now, or the one it had when it was read. */
  titleOf({ sessionId, title }: Pick<KnownSession, 'sessionId' | 'title'>): string {
    const { db } = this.#deps;
    const cached = db.getCachedSessionInfo(sessionId);
    const titles = [db.getMeta(sessionId)?.name, cached?.customTitle, cached?.aiTitle, cached?.summary, title];
    return titles.find(Boolean) ?? 'Untitled';
  }

  // --- What a project shows ---

  settings(projectId: string): ActivitySettings {
    return this.store.settings(projectId);
  }

  /** How the reading of the transcripts of before goes, null when it is over. */
  progress(): ActivityProgress | null {
    return this.#deps.progress();
  }

  /** The transcripts of before are still being read: what is counted now may grow. */
  isReadingPast(): boolean {
    return this.progress() !== null;
  }

  /** What some sessions did, what it cost and its signals: with hundreds of thousands of actions it takes a second or two. */
  async count(ask: CountAsk): Promise<ActivityCounts> {
    return this.#deps.count?.(ask) ?? countActivity(this.#deps.database, ask);
  }

  /** Turning the index off deletes what it holds of the project. */
  saveSetting(projectId: string, use: ActivityUse, value: 'on' | 'off'): ActivitySettings {
    this.store.saveSetting(projectId, use, value);
    if (use === 'output' && value === 'off') this.store.dropSizes(this.sessionsOf(projectId).map(({ sessionId }) => sessionId));
    if (use === 'index' && value === 'off') {
      this.store.forget(this.sessionsOf(projectId).map(({ sessionId }) => sessionId));
      this.store.forgetReviews(projectId);
    }
    return this.settings(projectId);
  }

  /** Everything the Activity tab shows. Between one question and the next the app's other work goes on. */
  async overview(projectId: string, span: { since?: string } = {}): Promise<ActivityOverview> {
    const settings = this.settings(projectId);
    const known = this.sessionsOf(projectId);
    const range = rangeOf(
      known.map(({ sessionId }) => sessionId),
      span,
    );
    const totals = this.queries.totals(range);
    await nextTurn();
    const tools = this.queries.tools(range);
    await nextTurn();
    const commands = this.queries.commands(range, TOP_COMMANDS);
    await nextTurn();
    const sessions = this.sessionRows(known, range, { limit: SESSIONS, hasCost: settings.cost });
    await nextTurn();
    const signals = settings.review ? await this.#signalsInTurns(range) : [];
    const usage = settings.cost ? this.queries.usage(range) : [];
    const weeks = settings.cost ? this.queries.weeks(range) : [];
    const outputs = settings.output ? await this.#outputsOf(known, range, settings.review) : {};
    return {
      settings,
      progress: this.progress(),
      totals,
      tools,
      commands,
      sessions,
      usage,
      weeks,
      signals,
      reviews: settings.review ? this.reviews(projectId) : [],
      ...outputs,
    };
  }

  /** The largest answers, and their signal: apart from the others, as an app of before cannot word a kind it does not know. */
  async #outputsOf(known: readonly KnownSession[], range: Range, hasReview: boolean): Promise<Pick<ActivityOverview, 'largest' | 'outputSignals'>> {
    await nextTurn();
    const byId = new Map(known.map((session) => [session.sessionId, session]));
    const largest = this.queries.largest(range, LARGEST).map((action) => ({ ...action, title: this.titleOf(present(byId.get(action.sessionId), 'session of the action')) }));
    if (!hasReview) return { largest, outputSignals: [] };
    await nextTurn();
    return { largest, outputSignals: this.signals(range, ['large-output']) };
  }

  /** The signals, a kind at a time: they are the longest to count. */
  async #signalsInTurns(range: Range): Promise<ActivitySignal[]> {
    const found: ActivitySignal[] = [];
    for (const kind of TOLD_FIRST) {
      found.push(...this.signals(range, [kind]));
      await nextTurn();
    }
    return found;
  }

  /** What some sessions did and used, the most recent first. */
  sessionRows(known: readonly KnownSession[], range: Range, { limit, hasCost }: { limit: number; hasCost: boolean }): ActivitySession[] {
    const byId = new Map(known.map((session) => [session.sessionId, session]));
    const usage = hasCost ? this.queries.usageBySession(range) : null;
    return this.queries.sessionRows(range, limit).map((row) => {
      const { cli = 'claude', title = null } = byId.get(row.sessionId) ?? {};
      return { ...row, cli, title: this.titleOf({ sessionId: row.sessionId, title }), usage: usage?.get(row.sessionId) ?? [] };
    });
  }

  search(projectId: string, search: ActivitySearch): ActivityPage {
    const known = this.sessionsOf(projectId);
    const ids = known.map(({ sessionId }) => sessionId);
    const page = this.queries.search(ids, search);
    // With a first page only: the next ones are of the same sessions and times.
    const { after, sessionId } = search;
    const agents = after === undefined ? { agents: this.queries.agents(rangeOf(sessionId === undefined ? ids : ids.filter((id) => id === sessionId), search)) } : {};
    const found = new Set(page.actions.map(({ sessionId }) => sessionId));
    return { ...page, ...agents, titles: Object.fromEntries(known.filter(({ sessionId }) => found.has(sessionId)).map((session) => [session.sessionId, this.titleOf(session)])) };
  }

  // --- The reviews of the harness ---

  /** The reviews of a project, the newest first, with the todos each one proposed. */
  reviews(projectId: string): ActivityReview[] {
    const saved = this.store.reviews(projectId);
    const todos = saved.length ? this.#deps.todosOf(projectId) : [];
    return saved.map(({ id, sessionId, at, scope }: SavedReview) => ({
      id,
      sessionId,
      at,
      sessions: scope.sessionIds.length,
      todos: todos.filter(({ text }) => text.includes(reviewMark(id))).map(({ text, ...todo }) => ({ ...todo, text: text.replace(reviewMark(id), '').trim() })),
    }));
  }
}
