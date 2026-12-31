// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The agent a project, or one of its tracks, starts its new sessions with.

import type Database from 'better-sqlite3';
import type { AgentDefaults, AgentDefaultScope } from '../../common/ipc/agents-api';

export interface DefaultPlace {
  scope: AgentDefaultScope;
  scopeId: string;
  projectId: string;
}

export class AgentDefaultsStore {
  readonly #db: Database.Database;

  constructor(db: Database.Database) {
    this.#db = db;
  }

  of(projectId: string): AgentDefaults {
    const rows = this.#db.prepare<[string], { scope: AgentDefaultScope; scopeId: string; profileId: string }>('SELECT scope, scopeId, profileId FROM agent_profile_defaults WHERE projectId = ?').all(projectId);
    return {
      project: rows.find(({ scope }) => scope === 'project')?.profileId ?? null,
      tracks: Object.fromEntries(rows.filter(({ scope }) => scope === 'track').map(({ scopeId, profileId }) => [scopeId, profileId])),
    };
  }

  /** With null the place has no default any more. */
  set({ scope, scopeId, projectId }: DefaultPlace, profileId: string | null): void {
    if (profileId === null) {
      this.#db.prepare<[string, string]>('DELETE FROM agent_profile_defaults WHERE scope = ? AND scopeId = ?').run(scope, scopeId);
      return;
    }
    this.#db.prepare<[string, string, string, string]>('INSERT OR REPLACE INTO agent_profile_defaults (scope, scopeId, projectId, profileId) VALUES (?, ?, ?, ?)').run(scope, scopeId, projectId, profileId);
  }

  forgetProfile(profileId: string): void {
    this.#db.prepare<[string]>('DELETE FROM agent_profile_defaults WHERE profileId = ?').run(profileId);
  }
}
