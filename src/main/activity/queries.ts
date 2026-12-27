// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What is asked of the activity in the database (store.ts): the actions of some
// sessions, and what they sum up to. The sessions are given by whoever asks,
// which knows what may be shown (the project's page, what a session may read).
import type Database from 'better-sqlite3';
import type { ActivityAction, ActivityAgent, ActivityAgentCount, ActivityCommand, ActivityPage, ActivitySearch, ActivitySession, ActivityTool, ActivityTotals, ActivityUsage, ActivityWeek } from '../../../shared/src/activity-types';
import { MAIN_AGENT, UNTYPED_AGENT } from '../../../shared/src/activity-text';
import { ofSignal } from './signal-kinds';
import { dayOf, type SessionFacts } from './store';
import { present } from '../../common/present';

/** Which actions: those of these sessions, from a time up to another (not included). */
export interface Range {
  sessionIds: readonly string[];
  since?: string;
  until?: string;
}

/** Where an action is told: the transcript, the CLI that wrote it, and the call's id there. */
export interface ActionPlace {
  path: string;
  cli: string;
  callId: string;
}

export type KnownSession = SessionFacts & { startedAt: string; endedAt: string };

/** What the sessions of one CLI cost. A model with an answer whose price is not known is in `unpriced`, and that answer is not counted. */
export interface CliCost {
  cli: string;
  usd: number;
  unpriced: string[];
}

/** How many of the commands run most often are listed. */
export const TOP_COMMANDS = 20;

const PAGE = 100;
const PAGE_MAX = 500;
const EVER = '9999';

const IN_RANGE = 'sessionId IN (SELECT value FROM json_each(@ids)) AND at >= @since AND at < @until';
export const IN_DAYS = 'sessionId IN (SELECT value FROM json_each(@ids)) AND day >= @firstDay AND day <= @lastDay';
const TOKENS = 'SUM(input) AS input, SUM(output) AS output, SUM(cacheRead) AS cacheRead, SUM(cacheWrite) AS cacheWrite';
const ACTION = 'id, sessionId, agent, callId, at, tool, target, state, durationMs, outputChars';

/** The models of a list the database made, by name. */
export const namesIn = (list: string): string[] => (JSON.parse(list) as string[]).sort((a, b) => a.localeCompare(b));

/** A row without the size nothing is known of: absent, not null. */
function sized<T extends { outputChars?: number | null }>({ outputChars, ...row }: T): Omit<T, 'outputChars'> & { outputChars?: number } {
  return { ...row, ...(typeof outputChars === 'number' && { outputChars }) };
}

const paramsOf = ({ sessionIds, since = '', until = EVER }: Range) => ({ ids: JSON.stringify(sessionIds), since, until });
/** Tokens are kept by day: the days of a range are those it has a part of, and it ends just before `until`. */
export const daysOf = ({ sessionIds, since, until }: Range) => ({
  ids: JSON.stringify(sessionIds),
  firstDay: since ? dayOf(since) : '',
  lastDay: until ? dayOf(new Date(Date.parse(until) - 1).toISOString()) : EVER,
});

/** Any text, as LIKE takes it with `\` before what is not a wildcard. */
const containing = (text: string): string => ['%', text.replace(/[\\%_]/g, (char) => `\\${char}`), '%'].join('');

/** The type of the subagent that did the action `a`; null when it is not known. */
const TYPE = '(SELECT type FROM activity_agents g WHERE g.sessionId = a.sessionId AND g.agent = a.agent)';

/** Which actions a type asks for: the session's own, or a subagent's. */
function byAgent(type: unknown): string {
  if (type === MAIN_AGENT) return 'agent IS NULL';
  return type === UNTYPED_AGENT ? `agent IS NOT NULL AND ${TYPE} IS NULL` : `${TYPE} = @agentType`;
}

/** What each part of a search asks of an action; `<` and `>` say which way a page goes on. */
const FILTERS: Partial<Record<string, (way: '<' | '>', value: unknown) => string>> = {
  tool: () => 'tool = @tool',
  state: () => 'state = @state',
  agentType: (_way, type) => byAgent(type),
  text: () => String.raw`(target LIKE @text ESCAPE '\' OR tool LIKE @text ESCAPE '\')`,
  after: (way) => `(at, id) ${way} (SELECT at, id FROM activity_actions WHERE id = @after)`,
};

function prepareAll(db: Database.Database) {
  return {
    sessions: db.prepare<[], KnownSession>('SELECT * FROM activity_sessions'),
    totals: db.prepare<[Record<string, unknown>], ActivityTotals>(`
      SELECT COUNT(DISTINCT sessionId) AS sessions, COUNT(*) AS actions, COALESCE(SUM(state = 'error'), 0) AS errors, COUNT(DISTINCT agent) AS agents
      FROM activity_actions WHERE ${IN_RANGE}`),
    tools: db.prepare<[Record<string, unknown>], Omit<ActivityTool, 'outputChars'> & { outputChars: number | null }>(`
      SELECT tool, COUNT(*) AS count, SUM(state = 'error') AS errors, SUM(outputChars) AS outputChars FROM activity_actions WHERE ${IN_RANGE} GROUP BY tool ORDER BY count DESC, tool`),
    commands: db.prepare<[Record<string, unknown>], ActivityCommand>(`
      SELECT gist AS target, COUNT(*) AS count, SUM(state = 'error') AS errors, COUNT(DISTINCT sessionId) AS sessions
      FROM activity_actions WHERE ${IN_RANGE} AND tool IN ('Bash', 'PowerShell') AND gist <> ''
      GROUP BY gist HAVING COUNT(*) > 1 ORDER BY count DESC, target LIMIT @limit`),
    // A model with an answer whose price is not known has no price: SUM would leave that answer out.
    usage: db.prepare<[Record<string, unknown>], ActivityUsage>(`
      SELECT model, ${TOKENS}, SUM(responses) AS responses, CASE WHEN COUNT(*) = COUNT(costUsd) THEN SUM(costUsd) END AS costUsd
      FROM activity_usage WHERE ${IN_DAYS} GROUP BY model ORDER BY costUsd DESC, output DESC`),
    agents: db.prepare<[Record<string, unknown>], ActivityAgentCount>(`
      SELECT g.type AS type, SUM(a.n) AS count, SUM(a.e) AS errors
      FROM (SELECT sessionId, agent, COUNT(*) AS n, SUM(state = 'error') AS e FROM activity_actions WHERE ${IN_RANGE} AND agent IS NOT NULL GROUP BY sessionId, agent) a
      LEFT JOIN activity_agents g USING (sessionId, agent) GROUP BY g.type ORDER BY count DESC, type`),
    agent: db.prepare<[string, string], ActivityAgent>('SELECT type, task, model FROM activity_agents WHERE sessionId = ? AND agent = ?'),
    usageBySession: db.prepare<[Record<string, unknown>], ActivityUsage & { sessionId: string }>(`
      SELECT sessionId, model, ${TOKENS}, SUM(responses) AS responses, CASE WHEN COUNT(*) = COUNT(costUsd) THEN SUM(costUsd) END AS costUsd
      FROM activity_usage WHERE ${IN_DAYS} GROUP BY sessionId, model ORDER BY costUsd DESC, output DESC`),
    weeks: db.prepare<[Record<string, unknown>], ActivityWeek>(`
      SELECT date(day, 'weekday 0', '-6 days') AS week, ${TOKENS}, TOTAL(costUsd) AS costUsd,
        COALESCE(SUM(responses) FILTER (WHERE costUsd IS NULL), 0) AS unpriced
      FROM activity_usage WHERE ${IN_DAYS} GROUP BY week ORDER BY week`),
    costs: db.prepare<[Record<string, unknown>], Omit<CliCost, 'unpriced'> & { unpriced: string }>(`
      SELECT s.cli, TOTAL(u.costUsd) AS usd, json_group_array(DISTINCT u.model) FILTER (WHERE u.costUsd IS NULL) AS unpriced
      FROM activity_usage u JOIN activity_sessions s USING (sessionId) WHERE ${IN_DAYS} GROUP BY s.cli ORDER BY s.cli`),
    rows: db.prepare<[Record<string, unknown>], Omit<ActivitySession, 'title' | 'cli' | 'usage'>>(`
      SELECT sessionId, MIN(at) AS startedAt, MAX(at) AS endedAt, COUNT(*) AS actions, SUM(state = 'error') AS errors, COUNT(DISTINCT agent) AS agents
      FROM activity_actions WHERE ${IN_RANGE} GROUP BY sessionId ORDER BY endedAt DESC LIMIT @limit`),
    action: db.prepare<[number], Omit<ActivityAction, 'outputChars'> & ActionPlace & { outputChars: number | null }>(`
      SELECT a.id, a.sessionId, a.agent, a.at, a.tool, a.target, a.state, a.durationMs, a.outputChars, a.callId, f.path, s.cli
      FROM activity_actions a JOIN activity_files f ON f.id = a.fileId JOIN activity_sessions s ON s.sessionId = a.sessionId WHERE a.id = ?`),
  };
}

export class ActivityQueries {
  readonly #db: Database.Database;
  readonly #stmts: ReturnType<typeof prepareAll>;

  /** The tables are the store's: it is built first. */
  constructor(db: Database.Database) {
    this.#db = db;
    this.#stmts = prepareAll(db);
  }

  /** Every session that has something, with the folder it ran in. */
  sessions(): KnownSession[] {
    return this.#stmts.sessions.all();
  }

  totals(range: Range): ActivityTotals {
    return present(this.#stmts.totals.get(paramsOf(range)), 'totals');
  }

  tools(range: Range): ActivityTool[] {
    return this.#stmts.tools.all(paramsOf(range)).map(sized);
  }

  /** The actions that gave back the most, the largest first; those whose size is not known are not among them. */
  largest(range: Range, limit: number): ActivityAction[] {
    return this.#db
      .prepare<[Record<string, unknown>], ActivityAction>(
        `
      SELECT ${ACTION} FROM activity_actions WHERE id IN (
        SELECT id FROM activity_actions WHERE ${IN_RANGE} AND outputChars > 0 ORDER BY outputChars DESC, id LIMIT @limit)
      ORDER BY outputChars DESC, id`,
      )
      .all({ ...paramsOf(range), limit })
      .map((row) => this.#named(row));
  }

  /** The commands run more than once, the most frequent first. */
  commands(range: Range, limit: number): ActivityCommand[] {
    return this.#stmts.commands.all({ ...paramsOf(range), limit });
  }

  /** What the subagents did, by their type, the busiest first. */
  agents(range: Range): ActivityAgentCount[] {
    return this.#stmts.agents.all(paramsOf(range));
  }

  usage(range: Range): ActivityUsage[] {
    return this.#stmts.usage.all(daysOf(range));
  }

  weeks(range: Range): ActivityWeek[] {
    return this.#stmts.weeks.all(daysOf(range));
  }

  /** What each CLI cost. */
  costs(range: Range): CliCost[] {
    return this.#stmts.costs.all(daysOf(range)).map(({ unpriced, ...cost }) => ({ ...cost, unpriced: namesIn(unpriced) }));
  }

  /** The tokens of each session, by model. */
  usageBySession(range: Range): Map<string, ActivityUsage[]> {
    const bySession = new Map<string, ActivityUsage[]>();
    for (const { sessionId, ...usage } of this.#stmts.usageBySession.all(daysOf(range))) bySession.set(sessionId, [...(bySession.get(sessionId) ?? []), usage]);
    return bySession;
  }

  /** The sessions that did something, the most recent first. */
  sessionRows(range: Range, limit: number): Omit<ActivitySession, 'title' | 'cli' | 'usage'>[] {
    return this.#stmts.rows.all({ ...paramsOf(range), limit });
  }

  /** One action, and where to read it again. */
  action(id: number): (ActivityAction & ActionPlace) | null {
    const row = this.#stmts.action.get(id);
    return row ? sized(row) : null;
  }

  /** The actions that match, a page at a time: a session's in its order, else the newest first. */
  search(sessionIds: readonly string[], { sessionId, limit = PAGE, since, until, signal, ...asked }: ActivitySearch): ActivityPage {
    const size = Math.min(limit, PAGE_MAX);
    const [way, order] = sessionId === undefined ? ['<' as const, 'at DESC, id DESC'] : ['>' as const, 'at, id'];
    const given = Object.entries(asked).flatMap(([name, value]) => {
      const filter = FILTERS[name]?.(way, value);
      return filter ? [{ filter, value: [name, name === 'text' ? containing(String(value)) : value] as const }] : [];
    });
    const where = [IN_RANGE, ...given.map(({ filter }) => filter), ...(signal ? [ofSignal(signal.kind)] : [])].join(' AND ');
    const range = { sessionIds: sessionId === undefined ? sessionIds : sessionIds.filter((id) => id === sessionId), ...(since && { since }), ...(until && { until }) };
    const rows = this.#db.prepare<[Record<string, unknown>], ActivityAction>(`SELECT ${ACTION} FROM activity_actions a WHERE ${where} ORDER BY ${order} LIMIT @size`).all({
      ...paramsOf(range),
      size: size + 1,
      ...(signal && { subject: signal.subject }),
      ...Object.fromEntries(given.map(({ value }) => value)),
    });
    return { actions: rows.slice(0, size).map((row) => this.#named(row)), more: rows.length > size };
  }

  /** An action with what is known of the subagent that did it. */
  #named(action: ActivityAction): ActivityAction {
    const subagent = action.agent === null ? undefined : this.#stmts.agent.get(action.sessionId, action.agent);
    return sized(subagent ? { ...action, subagent } : action);
  }
}
