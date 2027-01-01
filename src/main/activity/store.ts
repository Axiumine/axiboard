// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The activity of the agents in the database: which transcripts were read and up
// to where, the actions and the tokens found in them, what a project switched,
// the reviews of the harness, and which session continues which. The tables are its own, made when the store is
// built. The indexing worker writes what it reads (scan.ts); the main process
// reads it (queries.ts). A transcript that Claude Code has deleted since keeps
// its actions here.
import type Database from 'better-sqlite3';
import type { ActivityAgent, ActivitySettings, ActivityUse } from '../../../shared/src/activity-types';
import type { ActivityEvent, CallEvent, OutputEvent, ResultEvent, UsageEvent } from './events';
import { costOf, costOfMore } from './pricing';
import { COMMANDS, gistOf } from './targets';
import { present } from '../../common/present';

const SCHEMA = `
  CREATE TABLE IF NOT EXISTS activity_files (
    id INTEGER PRIMARY KEY,
    path TEXT NOT NULL UNIQUE,
    sessionId TEXT NOT NULL,
    agent TEXT,
    stamp TEXT NOT NULL,
    head TEXT NOT NULL,
    offset INTEGER NOT NULL,
    state TEXT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS activity_files_session ON activity_files (sessionId);
  CREATE INDEX IF NOT EXISTS activity_files_agent ON activity_files (agent);
  CREATE TABLE IF NOT EXISTS activity_sessions (
    sessionId TEXT PRIMARY KEY,
    cli TEXT NOT NULL,
    projectPath TEXT,
    title TEXT,
    startedAt TEXT NOT NULL,
    endedAt TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS activity_actions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    fileId INTEGER NOT NULL,
    sessionId TEXT NOT NULL,
    agent TEXT,
    callId TEXT NOT NULL,
    at TEXT NOT NULL,
    tool TEXT NOT NULL,
    target TEXT NOT NULL,
    gist TEXT,
    state TEXT NOT NULL DEFAULT 'open',
    durationMs INTEGER
  );
  CREATE INDEX IF NOT EXISTS activity_actions_session ON activity_actions (sessionId, at);
  CREATE INDEX IF NOT EXISTS activity_actions_call ON activity_actions (fileId, callId);
  -- The subagents are counted with every first page of a search, in the main process: from this index alone.
  CREATE INDEX IF NOT EXISTS activity_actions_agents ON activity_actions (sessionId, at, agent, state) WHERE agent IS NOT NULL;
  CREATE TABLE IF NOT EXISTS activity_agents (
    sessionId TEXT NOT NULL,
    agent TEXT NOT NULL,
    type TEXT,
    task TEXT,
    model TEXT,
    PRIMARY KEY (sessionId, agent)
  );
  CREATE TABLE IF NOT EXISTS activity_usage (
    fileId INTEGER NOT NULL,
    sessionId TEXT NOT NULL,
    model TEXT NOT NULL,
    day TEXT NOT NULL,
    input INTEGER NOT NULL,
    output INTEGER NOT NULL,
    cacheRead INTEGER NOT NULL,
    cacheWrite INTEGER NOT NULL,
    responses INTEGER NOT NULL,
    costUsd REAL,
    PRIMARY KEY (fileId, model, day)
  );
  CREATE INDEX IF NOT EXISTS activity_usage_session ON activity_usage (sessionId, day);
  -- A row turns a use off; for 'memory', which is off until the user wants it, a row turns it on.
  CREATE TABLE IF NOT EXISTS activity_off (
    projectId TEXT NOT NULL,
    use TEXT NOT NULL,
    PRIMARY KEY (projectId, use)
  );
  CREATE TABLE IF NOT EXISTS activity_reviews (
    id TEXT PRIMARY KEY,
    projectId TEXT NOT NULL,
    sessionId TEXT NOT NULL,
    at TEXT NOT NULL,
    scope TEXT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS activity_reviews_project ON activity_reviews (projectId, at);
  -- A session that continues another one may read it (manage/read-scope.ts).
  CREATE TABLE IF NOT EXISTS session_handoffs (
    sessionId TEXT NOT NULL,
    fromSessionId TEXT NOT NULL,
    projectId TEXT,
    title TEXT NOT NULL,
    at TEXT NOT NULL,
    PRIMARY KEY (sessionId, fromSessionId)
  );
  CREATE TABLE IF NOT EXISTS activity_gone (sessionId TEXT PRIMARY KEY);
  CREATE TABLE IF NOT EXISTS activity_since (projectId TEXT PRIMARY KEY, since TEXT NOT NULL);
`;

/**
 * The size of each answer, added to the databases of before. The index the totals are read from holds it, and takes the
 * place of the one without it.
 */
function addOutputSizes(db: Database.Database): void {
  const columns = db.prepare<[], { name: string }>('PRAGMA table_info(activity_actions)').all();
  if (!columns.some(({ name }) => name === 'outputChars')) db.exec('ALTER TABLE activity_actions ADD COLUMN outputChars INTEGER');
  db.exec(`CREATE INDEX IF NOT EXISTS activity_actions_sizes ON activity_actions (sessionId, tool, at, state, agent, gist, outputChars);
    DROP INDEX IF EXISTS activity_actions_sum`);
}

/** A transcript, or a session of OpenCode's database, as far as it was read. */
export interface FileCursor {
  id: number;
  path: string;
  sessionId: string;
  agent: string | null;
  /** What it was when it was last read whole (size and time): while it is the same there is nothing new. */
  stamp: string;
  /** The start of the file: when it changes, the file is another one. */
  head: string;
  offset: number;
  /** What its reader must remember, as JSON. */
  state: string;
}

export interface SessionFacts {
  sessionId: string;
  cli: string;
  projectPath: string | null;
  title: string | null;
}

/** A review as it was asked for, with the sessions it reads. */
export interface SavedReview {
  id: string;
  projectId: string;
  sessionId: string;
  at: string;
  scope: { sessionIds: string[]; until: string };
}

/** A session that continues another: it may read that one. */
export interface Handoff {
  sessionId: string;
  fromSessionId: string;
  /** The project of the one it continues, which it is deleted with; null outside any. */
  projectId: string | null;
  /** The title of the one it continues, masked. */
  title: string;
  at: string;
}

const USES: readonly ActivityUse[] = ['index', 'cost', 'output', 'view', 'review', 'memory'];
export const isActivityUse = (value: unknown): value is ActivityUse => USES.some((use) => use === value);

/** The day of an ISO time where the user is, YYYY-MM-DD. */
export function dayOf(at: string): string {
  const date = new Date(at);
  return [date.getFullYear(), date.getMonth() + 1, date.getDate()].map((part) => String(part).padStart(2, '0')).join('-');
}

function prepareAgents(db: Database.Database) {
  return {
    // Only with actions: what the user deleted of the past does not come back with its subagents.
    agent: db.prepare<[Record<string, unknown>]>(`
      INSERT INTO activity_agents (sessionId, agent, type, task, model)
      SELECT @sessionId, @agent, @type, @task, @model WHERE EXISTS (SELECT 1 FROM activity_actions WHERE sessionId = @sessionId AND agent = @agent)
      ON CONFLICT(sessionId, agent) DO UPDATE SET type = COALESCE(@type, type), task = COALESCE(@task, task), model = COALESCE(@model, model)`),
    dropAgents: db.prepare<[string]>('DELETE FROM activity_agents WHERE sessionId = ?'),
  };
}

function prepareSizes(db: Database.Database) {
  return {
    // On one action of the call: a patch of three files gave one answer.
    size: db.prepare<[Record<string, unknown>]>(`
      UPDATE activity_actions SET outputChars = @outputChars
      WHERE id = (SELECT MIN(id) FROM activity_actions WHERE fileId = @fileId AND callId = @callId)`),
    dropSizes: db.prepare<[string]>('UPDATE activity_actions SET outputChars = NULL WHERE sessionId = ? AND outputChars IS NOT NULL'),
  };
}

function prepareHandoffs(db: Database.Database) {
  return {
    addHandoff: db.prepare<[Record<string, unknown>]>(`
      INSERT OR REPLACE INTO session_handoffs (sessionId, fromSessionId, projectId, title, at)
      VALUES (@sessionId, @fromSessionId, @projectId, @title, @at)`),
    continuedFrom: db.prepare<[string], { fromSessionId: string }>('SELECT fromSessionId FROM session_handoffs WHERE sessionId = ? ORDER BY rowid'),
    handoffs: db.prepare<[], Handoff>('SELECT sessionId, fromSessionId, projectId, title, at FROM session_handoffs ORDER BY rowid'),
    copyHandoffs: db.prepare<[string, string]>(`
      INSERT OR IGNORE INTO session_handoffs (sessionId, fromSessionId, projectId, title, at)
      SELECT ?, fromSessionId, projectId, title, at FROM session_handoffs WHERE sessionId = ? ORDER BY rowid`),
    copyHandoffsOf: db.prepare<[string, string]>(`
      INSERT OR IGNORE INTO session_handoffs (sessionId, fromSessionId, projectId, title, at)
      SELECT sessionId, ?, projectId, title, at FROM session_handoffs WHERE fromSessionId = ? ORDER BY rowid`),
  };
}

function prepareAll(db: Database.Database) {
  return {
    file: db.prepare<[string], FileCursor>('SELECT * FROM activity_files WHERE path = ?'),
    stamps: db.prepare<[], { path: string; stamp: string }>('SELECT path, stamp FROM activity_files'),
    ownerOfAgent: db.prepare<[string], { sessionId: string }>('SELECT sessionId FROM activity_files WHERE agent = ?'),
    pathOfAgent: db.prepare<[string, string], { path: string }>('SELECT path FROM activity_files WHERE agent = ? AND path <> ? ORDER BY id LIMIT 1'),
    addFile: db.prepare<[Record<string, unknown>]>(`
      INSERT INTO activity_files (path, sessionId, agent, stamp, head, offset, state)
      VALUES (@path, @sessionId, @agent, '', @head, 0, 'null')`),
    saveFile: db.prepare<[Record<string, unknown>]>('UPDATE activity_files SET stamp = @stamp, offset = @offset, state = @state WHERE id = @id'),
    dropFile: db.prepare<[number]>('DELETE FROM activity_files WHERE id = ?'),
    dropActions: db.prepare<[number]>('DELETE FROM activity_actions WHERE fileId = ?'),
    dropUsage: db.prepare<[number]>('DELETE FROM activity_usage WHERE fileId = ?'),
    filesOf: db.prepare<[string], { id: number }>('SELECT id FROM activity_files WHERE sessionId = ?'),
    dropSession: db.prepare<[string]>('DELETE FROM activity_sessions WHERE sessionId = ?'),
    ...prepareAgents(db),
    ...prepareHandoffs(db),
    ...prepareSizes(db),
    session: db.prepare<[Record<string, unknown>]>(`
      INSERT INTO activity_sessions (sessionId, cli, projectPath, title, startedAt, endedAt)
      VALUES (@sessionId, @cli, @projectPath, @title, @from, @to)
      ON CONFLICT(sessionId) DO UPDATE SET cli = @cli, projectPath = @projectPath, title = @title,
        startedAt = MIN(startedAt, @from), endedAt = MAX(endedAt, @to)`),
    call: db.prepare<[Record<string, unknown>]>(`
      INSERT INTO activity_actions (fileId, sessionId, agent, callId, at, tool, target, gist)
      VALUES (@fileId, @sessionId, @agent, @callId, @at, @tool, @target, @gist)`),
    isCopy: db.prepare<[Record<string, unknown>], { id: number }>('SELECT id FROM activity_actions WHERE sessionId = @sessionId AND at = @at AND callId = @callId AND fileId <> @fileId LIMIT 1'),
    result: db.prepare<[Record<string, unknown>]>(`
      UPDATE activity_actions SET state = @state,
        durationMs = COALESCE(@durationMs, MAX(0, CAST(ROUND((julianday(@at) - julianday(at)) * 86400000) AS INTEGER)))
      WHERE fileId = @fileId AND callId = @callId`),
    usage: db.prepare<[Record<string, unknown>]>(`
      INSERT INTO activity_usage (fileId, sessionId, model, day, input, output, cacheRead, cacheWrite, responses, costUsd)
      VALUES (@fileId, @sessionId, @model, @day, @input, @output, @cacheRead, @cacheWrite, @responses, @costUsd)
      ON CONFLICT(fileId, model, day) DO UPDATE SET input = input + @input, output = output + @output, cacheRead = cacheRead + @cacheRead,
        cacheWrite = cacheWrite + @cacheWrite, responses = responses + @responses, costUsd = costUsd + @costUsd`),
    off: db.prepare<[], { projectId: string; use: string }>('SELECT projectId, use FROM activity_off'),
    turnOff: db.prepare<[string, string]>('INSERT OR IGNORE INTO activity_off (projectId, use) VALUES (?, ?)'),
    turnOn: db.prepare<[string, string]>('DELETE FROM activity_off WHERE projectId = ? AND use = ?'),
    since: db.prepare<[string], { since: string }>('SELECT since FROM activity_since WHERE projectId = ?'),
    addReview: db.prepare<[Record<string, unknown>]>(`
      INSERT INTO activity_reviews (id, projectId, sessionId, at, scope) VALUES (@id, @projectId, @sessionId, @at, @scope)`),
    reviewed: db.prepare<[string], { scope: string }>('SELECT scope FROM activity_reviews WHERE sessionId = ?'),
    dropReviews: db.prepare<[string]>('DELETE FROM activity_reviews WHERE projectId = ?'),
    rekeyReview: db.prepare<[string, string]>('UPDATE activity_reviews SET sessionId = ? WHERE sessionId = ?'),
    reviews: db.prepare<[string], Record<'id' | 'projectId' | 'sessionId' | 'at' | 'scope', string>>('SELECT * FROM activity_reviews WHERE projectId = ? ORDER BY at DESC'),
  };
}

type Statements = ReturnType<typeof prepareAll>;

export class ActivityStore {
  readonly #stmts: Statements;
  readonly #commit: Database.Transaction<(file: FileCursor, facts: SessionFacts, events: readonly ActivityEvent[], subagent: ActivityAgent | null) => void>;
  readonly #forget: Database.Transaction<(sessionIds: readonly string[]) => void>;

  constructor(db: Database.Database) {
    db.exec(SCHEMA);
    addOutputSizes(db);
    this.#stmts = prepareAll(db);
    this.#commit = db.transaction((file: FileCursor, facts: SessionFacts, events: readonly ActivityEvent[], subagent: ActivityAgent | null) => {
      this.#write(file, facts, events);
      if (subagent) this.#stmts.agent.run({ sessionId: file.sessionId, agent: file.agent, ...subagent });
    });
    this.#forget = db.transaction((sessionIds: readonly string[]) => {
      for (const id of sessionIds) this.#forgetSession(id);
    });
  }

  // --- What was read ---

  /** The stamp of each transcript when it was last read, by its path. */
  stamps(): Map<string, string> {
    return new Map(this.#stmts.stamps.all().map(({ path, stamp }) => [path, stamp]));
  }

  /** Where the reading of a transcript goes on from: its cursor, or a new one when it is another file than it was. */
  open(path: string, whose: { sessionId: string; agent: string | null; head: string; size: number }): FileCursor {
    const known = this.#stmts.file.get(path);
    if (known && known.head === whose.head && known.offset <= whose.size) return known;
    if (known) this.#dropFile(known.id);
    const { sessionId, agent, head } = whose;
    this.#stmts.addFile.run({ path, sessionId, agent, head });
    return present(this.#stmts.file.get(path), 'row of the file just added');
  }

  /** What was found in a part of a transcript, and where the next part starts: all of it or none. */
  commit(file: FileCursor, facts: SessionFacts, events: readonly ActivityEvent[], subagent: ActivityAgent | null = null): void {
    // Immediate, as forget: it reads before it writes, and the main process writes while the indexing worker reads.
    this.#commit.immediate(file, facts, events, subagent);
  }

  /** The session a subagent's transcript was filed under, when it was read. */
  sessionOfAgent(agent: string): string | null {
    return this.#stmts.ownerOfAgent.get(agent)?.sessionId ?? null;
  }

  /** Another transcript of the same subagent, read before this one; null when there is none. */
  pathOfAgent(agent: string, notThis: string): string | null {
    return this.#stmts.pathOfAgent.get(agent, notThis)?.path ?? null;
  }

  /** Deletes what is known of some sessions; their transcripts are read again from the start, if they are ever read. */
  forget(sessionIds: readonly string[]): void {
    this.#forget.immediate(sessionIds);
  }

  /** Deletes the sizes of the answers of some sessions; the actions stay. */
  dropSizes(sessionIds: readonly string[]): void {
    for (const id of sessionIds) this.#stmts.dropSizes.run(id);
  }

  #dropFile(id: number): void {
    this.#stmts.dropActions.run(id);
    this.#stmts.dropUsage.run(id);
    this.#stmts.dropFile.run(id);
  }

  #forgetSession(sessionId: string): void {
    for (const { id } of this.#stmts.filesOf.all(sessionId)) this.#dropFile(id);
    this.#stmts.dropAgents.run(sessionId);
    this.#stmts.dropSession.run(sessionId);
  }

  #write(file: FileCursor, facts: SessionFacts, events: readonly ActivityEvent[]): void {
    const where = { fileId: file.id, sessionId: file.sessionId };
    const { calls, answers } = this.#copiesIn(where, events);
    for (const event of events) {
      if (event.kind === 'result') this.#writeResult(file.id, event);
      else if (event.kind === 'output') this.#writeSize(file.id, event);
      else if (event.kind === 'usage') {
        if (!answers.has(event.answer)) this.#writeUsage(where, event);
      } else if (!calls.has(event)) this.#writeCall(where, event);
    }
    const times = events.map(({ at }) => at).sort((a, b) => (a < b ? -1 : 1));
    if (times.length) this.#stmts.session.run({ ...facts, from: times[0], to: times.at(-1) });
    const { changes } = this.#stmts.saveFile.run({ id: file.id, stamp: file.stamp, offset: file.offset, state: file.state });
    // Forgotten meanwhile (its project turned the index off): nothing of it is kept.
    if (changes === 0) throw new Error('This transcript was forgotten while it was read');
  }

  /**
   * A subagent that starts from another's conversation has a copy of it: its calls, and the tokens of the answers they are in, are
   * counted where they were read first. An answer is known by its calls: every one of a copy that Claude Code makes has some.
   */
  #copiesIn(where: { fileId: number; sessionId: string }, events: readonly ActivityEvent[]): { calls: Set<CallEvent>; answers: Set<string | undefined> } {
    const calls = new Set(events.filter((event): event is CallEvent => event.kind === 'call' && this.#stmts.isCopy.get({ ...where, callId: event.id, at: event.at }) !== undefined));
    return { calls, answers: new Set([...calls].flatMap(({ answer }) => (answer ? [answer] : []))) };
  }

  #writeCall(where: { fileId: number; sessionId: string }, { id, at, tool, targets, agent }: CallEvent): void {
    for (const target of targets) this.#stmts.call.run({ ...where, agent, callId: id, at, tool, target, gist: COMMANDS.has(tool) ? gistOf(target) : null });
  }

  #writeResult(fileId: number, event: ResultEvent): void {
    const { id, at, state, durationMs } = event;
    this.#stmts.result.run({ fileId, callId: id, at, state, durationMs: durationMs ?? null });
    this.#writeSize(fileId, event);
  }

  #writeSize(fileId: number, { id, outputChars }: ResultEvent | OutputEvent): void {
    if (typeof outputChars === 'number') this.#stmts.size.run({ fileId, callId: id, outputChars });
  }

  #writeUsage(where: { fileId: number; sessionId: string }, { at, model, tokens, responses, costUsd, fast, before }: UsageEvent): void {
    const isFast = fast === true;
    const cost = before ? costOfMore(model, tokens, { before, isFast }) : costOf(model, tokens, isFast);
    this.#stmts.usage.run({
      ...where,
      model,
      day: dayOf(at),
      input: tokens.input,
      output: tokens.output,
      cacheRead: tokens.cacheRead,
      cacheWrite: tokens.cacheWrite + tokens.cacheWriteLong,
      responses,
      costUsd: costUsd ?? cost,
    });
  }

  // --- What a project turned off ---

  /** The projects that turned something off, and what. */
  turnedOff(): Map<string, Set<string>> {
    const off = new Map<string, Set<string>>();
    for (const { projectId, use } of this.#stmts.off.all()) off.set(projectId, (off.get(projectId) ?? new Set()).add(use));
    return off;
  }

  /** What a project shows: nothing works without the index. */
  settings(projectId: string): ActivitySettings {
    const off = this.turnedOff().get(projectId) ?? new Set<string>();
    return { index: !off.has('index'), cost: !off.has('cost'), output: !off.has('output'), view: !off.has('view'), review: !off.has('review'), memory: off.has('memory') };
  }

  saveSetting(projectId: string, use: ActivityUse, value: 'on' | 'off'): void {
    // A row says the use is not as it starts: on for every one but `memory`.
    if ((value === 'on') === (use !== 'memory')) this.#stmts.turnOn.run(projectId, use);
    else this.#stmts.turnOff.run(projectId, use);
  }

  /** The time before which nothing of a project is kept, as the user deleted it; none when they never did. */
  keptSince(projectId: string): string {
    return this.#stmts.since.get(projectId)?.since ?? '';
  }

  // --- The reviews of the harness ---

  addReview(review: SavedReview): void {
    this.#stmts.addReview.run({ ...review, scope: JSON.stringify(review.scope) });
  }

  /** The sessions a review was given to read; none for any other session. */
  reviewed(sessionId: string): string[] {
    return this.#stmts.reviewed.all(sessionId).flatMap(({ scope }) => (JSON.parse(scope) as SavedReview['scope']).sessionIds);
  }

  /** Deletes the reviews of a project, and with them what they were given to read. The todos they proposed are the plan's. */
  forgetReviews(projectId: string): void {
    this.#stmts.dropReviews.run(projectId);
  }

  /** Codex and OpenCode give a session its id after it has started. */
  rekeyReview(oldId: string, newId: string): void {
    this.#stmts.rekeyReview.run(newId, oldId);
  }

  // --- The sessions that continue another ---

  addHandoff(handoff: Handoff): void {
    this.#stmts.addHandoff.run({ ...handoff });
  }

  /** The sessions a session continues, which it may read; none for most. */
  continuedFrom(sessionId: string): string[] {
    return this.#stmts.continuedFrom.all(sessionId).map(({ fromSessionId }) => fromSessionId);
  }

  /** Every link, the oldest first. */
  handoffs(): Handoff[] {
    return this.#stmts.handoffs.all();
  }

  /** A fork carries what its source continues. Whether there was any. */
  copyHandoffs(fromId: string, toId: string): boolean {
    return this.#stmts.copyHandoffs.run(toId, fromId).changes > 0;
  }

  /**
   * A session took another id, either side of a link. The links under the old id stay: its transcript is still
   * there, and what names it by that id must go on reading it. Whether there was a link.
   */
  changeHandoffId(oldId: string, newId: string): boolean {
    const continuing = this.copyHandoffs(oldId, newId);
    return this.#stmts.copyHandoffsOf.run(newId, oldId).changes > 0 || continuing;
  }

  /** The reviews of a project, the newest first. */
  reviews(projectId: string): SavedReview[] {
    return this.#stmts.reviews.all(projectId).map((row) => ({ ...row, scope: JSON.parse(row.scope) as SavedReview['scope'] }));
  }
}
