// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The agent profiles in the database, with the revisions of their instructions. What their sessions are is in
// links.ts, the default agents in defaults.ts, the figures of what they know in knowledge-store.ts.

import type Database from 'better-sqlite3';
import { readAgentDraft, type AgentProfile, type AgentRevision } from '../../../shared/src/agent-profile';
import { AgentDefaultsStore } from './defaults';
import { deleteQualityOfAgent } from './quality/schema';
import { deleteKnowledge, knowledgeCounts, type KnowledgeCounts } from './knowledge-store';
import { AgentLinks } from './links';
import { createAgentTables } from './schema';
import { forgetTrials } from './trials/schema';

/** How many revisions of the instructions are kept. */
export const KEPT_REVISIONS = 50;

type ProfileRow = Omit<AgentProfile, 'permissions' | 'toolGroups' | 'callable' | 'proposes' | 'approved'> & { permissions: string; toolGroups: string | null; callable: number; proposes: number; approved: number };

const COLUMNS = [...['id', 'slug', 'name', 'role', 'instructions', 'revision', 'cli', 'model', 'effort', 'claudeConfigDir', 'permissions', 'toolGroups'], ...['callable', 'proposes', 'icon', 'color', 'status', 'sortOrder', 'origin', 'approved', 'createdAt', 'updatedAt']];
const SELECT = `SELECT ${COLUMNS.join(', ')} FROM agent_profiles`;

/** The JSON columns, read with the checks of a draft. */
function jsonOf({ permissions, toolGroups }: ProfileRow): Pick<AgentProfile, 'permissions' | 'toolGroups'> {
  const read = readAgentDraft({ permissions: JSON.parse(permissions) as unknown, toolGroups: toolGroups === null ? null : (JSON.parse(toolGroups) as unknown) });
  return { permissions: {}, toolGroups: null, ...read };
}

function profileOf(row: ProfileRow): AgentProfile {
  return {
    ...row,
    ...jsonOf(row),
    callable: row.callable === 1,
    proposes: row.proposes === 1,
    approved: row.approved === 1,
  };
}

function rowOf(profile: AgentProfile): ProfileRow {
  return {
    ...profile,
    permissions: JSON.stringify(profile.permissions),
    toolGroups: profile.toolGroups === null ? null : JSON.stringify(profile.toolGroups),
    callable: Number(profile.callable),
    proposes: Number(profile.proposes),
    approved: Number(profile.approved),
  };
}

export class AgentStore {
  readonly links: AgentLinks;
  readonly defaults: AgentDefaultsStore;
  readonly #db: Database.Database;

  constructor(db: Database.Database) {
    createAgentTables(db);
    this.#db = db;
    this.links = new AgentLinks(db);
    this.defaults = new AgentDefaultsStore(db);
  }

  /** Every profile, in the user's order. */
  list(): AgentProfile[] {
    return this.#db.prepare<[], ProfileRow>(`${SELECT} ORDER BY sortOrder, createdAt, id`).all().map(profileOf);
  }

  get(id: string): AgentProfile | null {
    const row = this.#db.prepare<[string], ProfileRow>(`${SELECT} WHERE id = ?`).get(id);
    return row ? profileOf(row) : null;
  }

  /** A new profile, with its first revision. */
  insert(profile: AgentProfile, by: string): void {
    this.#db.transaction(() => {
      const values = COLUMNS.map((column) => `@${column}`).join(', ');
      this.#db.prepare<[ProfileRow]>(`INSERT INTO agent_profiles (${COLUMNS.join(', ')}) VALUES (${values})`).run(rowOf(profile));
      this.#keep(profile, by);
    })();
  }

  /** Writes a profile again; with `by`, its instructions are a new revision. */
  save(profile: AgentProfile, by?: string): void {
    this.#db.transaction(() => {
      const set = COLUMNS.filter((column) => column !== 'id')
        .map((column) => `${column} = @${column}`)
        .join(', ');
      this.#db.prepare<[ProfileRow]>(`UPDATE agent_profiles SET ${set} WHERE id = @id`).run(rowOf(profile));
      if (by !== undefined) this.#keep(profile, by);
    })();
  }

  /** The profiles in this order. */
  setOrder(ids: readonly string[]): void {
    const place = this.#db.prepare<[number, string]>('UPDATE agent_profiles SET sortOrder = ? WHERE id = ?');
    this.#db.transaction(() => {
      ids.forEach((id, index) => place.run(index, id));
    })();
  }

  /** The revisions of the instructions, the latest first. */
  revisions(profileId: string): AgentRevision[] {
    return this.#db.prepare<[string], AgentRevision>('SELECT revision, instructions, at, "by" FROM agent_profile_revisions WHERE profileId = ? ORDER BY revision DESC').all(profileId);
  }

  /** The agent and all it knows. Its sessions keep its name, and its scheduled tasks are paused: how many is returned. */
  delete(id: string): number {
    let paused = 0;
    this.#db.transaction(() => {
      this.#db.prepare<[string]>('DELETE FROM agent_profiles WHERE id = ?').run(id);
      this.#db.prepare<[string]>('DELETE FROM agent_profile_revisions WHERE profileId = ?').run(id);
      deleteKnowledge(this.#db, id);
      forgetTrials(this.#db, id);
      deleteQualityOfAgent(this.#db, id);
      this.defaults.forgetProfile(id);
      this.links.forgetProfile(id);
      paused = this.#db.prepare<[string]>('UPDATE schedules SET enabled = 0 WHERE agentProfileId = ? AND enabled = 1').run(id).changes;
    })();
    return paused;
  }

  knowledgeCounts(): Map<string, KnowledgeCounts> {
    return knowledgeCounts(this.#db);
  }

  /** The agents that have a scheduled task. */
  scheduled(): Set<string> {
    const rows = this.#db.prepare<[], { agentProfileId: string }>('SELECT DISTINCT agentProfileId FROM schedules WHERE agentProfileId IS NOT NULL').all();
    return new Set(rows.map(({ agentProfileId }) => agentProfileId));
  }

  #keep({ id, revision, instructions, updatedAt }: AgentProfile, by: string): void {
    this.#db.prepare<[string, number, string, string, string]>('INSERT INTO agent_profile_revisions (profileId, revision, instructions, at, "by") VALUES (?, ?, ?, ?, ?)').run(id, revision, instructions, updatedAt, by);
    this.#db.prepare<[string, number]>('DELETE FROM agent_profile_revisions WHERE profileId = ? AND revision <= ?').run(id, revision - KEPT_REVISIONS);
  }
}
