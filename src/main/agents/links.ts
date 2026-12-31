// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Which agent each session is of, with what it started with. Written once: a resume reads it and does not change it.

import type Database from 'better-sqlite3';
import { readAgentDraft, type AgentChoices, type AgentSessionLink, type AgentToolGroup } from '../../../shared/src/agent-profile';

/** How many sessions one page of an agent has. */
export const SESSIONS_PAGE = 50;

/** The agent of a session as the session lists carry it: a deleted one keeps the name it had. */
export interface SessionAgent {
  agentId: string;
  agentName: string;
}

type NameRow = SessionAgent & { sessionId: string };

const NAMES = 'SELECT l.sessionId, l.profileId AS agentId, COALESCE(p.name, l.profileName) AS agentName FROM agent_profile_sessions l LEFT JOIN agent_profiles p ON p.id = l.profileId';

/** The agent of every session that has one; none without a database. */
export function sessionAgents(database: Database.Database | undefined): Map<string, SessionAgent> {
  const rows = database?.prepare<[], NameRow>(NAMES).all() ?? [];
  return new Map(rows.map(({ sessionId, agentId, agentName }) => [sessionId, { agentId, agentName }]));
}

/** The agent a new session may go on with: the one of `sessionId`, while it is there, active and approved. */
export function goingOnAgent(database: Database.Database | undefined, sessionId: string): string | null {
  const query = "SELECT p.id FROM agent_profile_sessions l JOIN agent_profiles p ON p.id = l.profileId WHERE l.sessionId = ? AND p.status = 'active' AND p.approved = 1";
  return database?.prepare<[string], { id: string }>(query).get(sessionId)?.id ?? null;
}

type LinkRow = Omit<AgentSessionLink, 'choices' | 'toolLimit'> & { choices: string | null; toolLimit: string | null };

const COLUMNS = 'sessionId, profileId, profileName, revision, how, fromSessionId, projectId, choices, toolLimit, startedAt';

const textOfJson = (value: object | null): string | null => (value === null ? null : JSON.stringify(value));

/** What was stored is read with the checks of a draft, whose keys the choices are. */
function choicesOf(text: string | null): AgentChoices | null {
  if (text === null) return null;
  return { cli: 'claude', model: '', effort: '', permissions: {}, ...readAgentDraft(JSON.parse(text)) };
}

function limitOf(text: string | null): AgentToolGroup[] | null {
  if (text === null) return null;
  return { toolGroups: null, ...readAgentDraft({ toolGroups: JSON.parse(text) as unknown }) }.toolGroups;
}

function linkOfRow({ choices, toolLimit, ...row }: LinkRow): AgentSessionLink {
  return { ...row, choices: choicesOf(choices), toolLimit: limitOf(toolLimit) };
}

export class AgentLinks {
  readonly #db: Database.Database;
  /** The agents that started again as new, when, and the id their sessions of before have. */
  readonly #retired = new Map<string, { id: string; at: string }>();

  constructor(db: Database.Database) {
    this.#db = db;
  }

  /** What a session was started with is of the agent of then: one that has started again as new since does not get it. */
  #ownerOf({ profileId, startedAt }: AgentSessionLink): string {
    const retired = this.#retired.get(profileId);
    return retired && startedAt <= retired.at ? retired.id : profileId;
  }

  /** False when the session has a link already: the first one stays. */
  linkSession(link: AgentSessionLink): boolean {
    const profileId = this.#ownerOf(link);
    const row: LinkRow = { ...link, profileId, choices: textOfJson(link.choices), toolLimit: textOfJson(link.toolLimit) };
    const values = COLUMNS.split(', ')
      .map((column) => `@${column}`)
      .join(', ');
    const isNew = this.#db.prepare<[LinkRow]>(`INSERT OR IGNORE INTO agent_profile_sessions (${COLUMNS}) VALUES (${values})`).run(row).changes > 0;
    if (isNew) this.noteUse(profileId, link.startedAt);
    return isNew;
  }

  /** The agent was used: only the first time is kept. Its links do not say it, as they go with their project. */
  noteUse(profileId: string, at: string): void {
    this.#db.prepare<[string, string]>('UPDATE agent_profiles SET firstUsedAt = ? WHERE id = ? AND firstUsedAt IS NULL').run(at, profileId);
  }

  linkOf(sessionId: string): AgentSessionLink | null {
    const row = this.#db.prepare<[string], LinkRow>(`SELECT ${COLUMNS} FROM agent_profile_sessions WHERE sessionId = ?`).get(sessionId);
    return row ? linkOfRow(row) : null;
  }

  /** A fork is of the same agent, with the same choices. False when there is nothing to copy. */
  copyLink(from: string, to: string): boolean {
    const link = this.linkOf(from);
    return link !== null && this.linkSession({ ...link, sessionId: to, startedAt: new Date().toISOString() });
  }

  /** The session changed its id. What it proposed goes with it. A link that `to` has already is kept. */
  moveLink(from: string, to: string): boolean {
    if (from === to) return false;
    // The sessions that came from it, an agent's or not, find it under its new id.
    this.#db.prepare<[string, string]>('UPDATE agent_profile_sessions SET fromSessionId = ? WHERE fromSessionId = ?').run(to, from);
    if (!this.linkOf(from)) return false;
    this.#db.prepare<[string, string]>('UPDATE OR IGNORE agent_profile_sessions SET sessionId = ? WHERE sessionId = ?').run(to, from);
    this.#db.prepare<[string]>('DELETE FROM agent_profile_sessions WHERE sessionId = ?').run(from);
    this.#db.prepare<[string, string]>('UPDATE agent_profile_memory SET sourceSessionId = ? WHERE sourceSessionId = ?').run(to, from);
    return true;
  }

  /** The parts of Axiboard the session may use from now on. */
  narrow(sessionId: string, toolLimit: AgentToolGroup[] | null): void {
    this.#db.prepare<[string | null, string]>('UPDATE agent_profile_sessions SET toolLimit = ? WHERE sessionId = ?').run(textOfJson(toolLimit), sessionId);
  }

  /** A page of the agent's sessions, the latest first. */
  sessionsOf(profileId: string, offset: number): { rows: AgentSessionLink[]; total: number } {
    const rows = this.#db.prepare<[string, number, number], LinkRow>(`SELECT ${COLUMNS} FROM agent_profile_sessions WHERE profileId = ? ORDER BY startedAt DESC, sessionId LIMIT ? OFFSET ?`).all(profileId, SESSIONS_PAGE, offset);
    const count = this.#db.prepare<[string], { n: number }>('SELECT COUNT(*) AS n FROM agent_profile_sessions WHERE profileId = ?').get(profileId);
    return { rows: rows.map(linkOfRow), total: Number(count?.n) };
  }

  /** Every session of an agent, or those in one project. */
  idsOf(profileId: string, projectId: string | null = null): string[] {
    const query = this.#db.prepare<[string, string | null, string | null], { sessionId: string }>('SELECT sessionId FROM agent_profile_sessions WHERE profileId = ? AND (? IS NULL OR projectId = ?)');
    return query.all(profileId, projectId, projectId).map(({ sessionId }) => sessionId);
  }

  /** How many sessions each agent has had. */
  counts(): Map<string, number> {
    const rows = this.#db.prepare<[], { profileId: string; n: number }>('SELECT profileId, COUNT(*) AS n FROM agent_profile_sessions GROUP BY profileId').all();
    return new Map(rows.map(({ profileId, n }) => [profileId, n]));
  }

  /**
   * The agent is deleted: its sessions keep its name, what they may use of Axiboard, and the permissions they began
   * with, so that a resume is no wider than they were. Its model and effort go.
   */
  forgetProfile(profileId: string): void {
    const kept = "CASE WHEN json_extract(choices, '$.permissions') = '{}' THEN NULL ELSE json_set(choices, '$.model', '', '$.effort', '') END";
    this.#db.prepare<[string]>(`UPDATE agent_profile_sessions SET choices = ${kept} WHERE profileId = ?`).run(profileId);
  }

  /** The agent starts again as new: its sessions are of `retired`, an agent that is no more, and it learns nothing from them. */
  retireSessions(profileId: string, retired: string): void {
    this.forgetProfile(profileId);
    this.#db.prepare<[string, string]>('UPDATE agent_profile_sessions SET profileId = ? WHERE profileId = ?').run(retired, profileId);
    this.#db.prepare<[string]>('UPDATE agent_profiles SET firstUsedAt = NULL WHERE id = ?').run(profileId);
  }

  /** Once it is done: a session that was starting meanwhile is of `retired` too. */
  startedAgain(profileId: string, retired: string, at: string): void {
    this.#retired.set(profileId, { id: retired, at });
  }
}
