// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The questions sessions asked agents (ask_agent), for the map of the sessions: who asked whom, when, and whether an answer
// came. Of the question its start alone is kept, with its secrets masked; of the answer nothing.

import { randomUUID } from 'node:crypto';
import type Database from 'better-sqlite3';
import type { MapQuestion } from '../../../shared/src/session-map/types';
import type { Consultation } from './consult';
import { maskSecrets, oneLine } from './knowledge-text';

const TEXT_MAX = 200;
/** How many are kept: the oldest go first. */
const MOST = 1000;
/** Longer than a question may wait for the user's yes and for its answer: the app quit before one came. */
const GIVEN_UP_MS = 15 * 60_000;

interface AskRow {
  id: string;
  sessionId: string;
  profileId: string;
  profileName: string;
  cli: string;
  question: string;
  outcome: MapQuestion['outcome'];
  askedAt: string;
}

const COLUMNS = 'id, sessionId, projectId, profileId, profileName, cli, question, outcome, askedAt';
/** An agent that is still there has the name it has now. */
const ALL = `SELECT a.id, a.sessionId, a.profileId, COALESCE(p.name, a.profileName) AS profileName, a.cli, a.question, a.outcome, a.askedAt
  FROM agent_asks a LEFT JOIN agent_profiles p ON p.id = a.profileId ORDER BY a.askedAt`;

const cut = (text: string): string => (text.length > TEXT_MAX ? `${text.slice(0, TEXT_MAX - 1).trimEnd()}…` : text);

export class AgentAsks {
  readonly #db: Database.Database;

  constructor(db: Database.Database) {
    this.#db = db;
  }

  /** Keeps a question that was just asked; its end is told to what is returned. */
  add({ profile, callerId, projectId, question }: Pick<Consultation, 'profile' | 'callerId' | 'projectId' | 'question'>, now = new Date()): (outcome: 'answered' | 'failed') => void {
    const id = randomUUID();
    const text = cut(oneLine(maskSecrets(question)));
    this.#db.prepare(`INSERT INTO agent_asks (${COLUMNS}) VALUES (?, ?, ?, ?, ?, ?, ?, 'waiting', ?)`).run(id, callerId, projectId, profile.id, profile.name, profile.cli, text, now.toISOString());
    this.#db.prepare<[number]>('DELETE FROM agent_asks WHERE id NOT IN (SELECT id FROM agent_asks ORDER BY askedAt DESC LIMIT ?)').run(MOST);
    return (outcome) => {
      this.#db.prepare<[string, string]>('UPDATE agent_asks SET outcome = ? WHERE id = ?').run(outcome, id);
    };
  }

  /** All of them, the oldest first. */
  list(now = Date.now()): MapQuestion[] {
    const rows = this.#db.prepare<[], AskRow>(ALL).all();
    return rows.map(({ id, sessionId, profileId, profileName, cli, question, outcome, askedAt }) => {
      const at = Date.parse(askedAt);
      const isLost = outcome === 'waiting' && now - at > GIVEN_UP_MS;
      return { id, sessionId, agent: { id: profileId, name: profileName }, cli, text: question, at, outcome: isLost ? 'failed' : outcome };
    });
  }

  /** A session that changed its id keeps its questions. */
  rekey(oldId: string, newId: string): void {
    this.#db.prepare<[string, string]>('UPDATE agent_asks SET sessionId = ? WHERE sessionId = ?').run(newId, oldId);
  }
}
