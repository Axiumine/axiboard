// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The skills of the agents. The database is their source: a skill is given to a session only while it is on and its
// text is the one the user approved (approvedHash). What a session writes waits as a proposal.

import { createHash } from 'node:crypto';
import type Database from 'better-sqlite3';
import { AGENT_SKILL_BODY_MAX, AGENT_SKILL_DESCRIPTION_MAX, isAgentSkillName, type AgentSkill } from '../../../shared/src/agent-knowledge';
import { fieldsOf } from '../../common/unknown-values';
import { Refusal } from '../session-control-messages';
import { manyLines, maskSecrets, oneLine, seenText, textOf } from './knowledge-text';
import { checkSkill } from './skill-check';

const NO_SKILL = 'There is no such skill.';
const COLUMNS = ['id', 'profileId', 'name', 'description', 'body', 'on', 'approvedHash', 'proposal', 'used', 'lastUsedAt', 'source', 'createdAt', 'updatedAt'];
const NAMES = COLUMNS.map((column) => `"${column}"`).join(', ');

type Stored = Omit<AgentSkill, 'warnings'>;
type Row = Omit<Stored, 'on' | 'proposal'> & { on: number; proposal: string | null };
/** The words of a skill: what is approved. */
export type SkillWords = Pick<AgentSkill, 'name' | 'description' | 'body'>;

export interface SkillDeps {
  db: Database.Database;
  now(): string;
  newId(): string;
}

const skillHash = ({ name, description, body }: SkillWords): string =>
  createHash('sha256')
    .update(JSON.stringify([name, description, body]))
    .digest('hex');

const isApproved = (skill: SkillWords & Pick<AgentSkill, 'approvedHash'>): boolean => skill.approvedHash === skillHash(skill);

function skillOf({ on, proposal, ...row }: Row): AgentSkill {
  const waiting = proposal === null ? null : (JSON.parse(proposal) as NonNullable<AgentSkill['proposal']>);
  const texts = [row.description, row.body, ...(waiting ? [waiting.description, waiting.body] : [])];
  return { ...row, on: on === 1, proposal: waiting, warnings: checkSkill(...texts) };
}

/** The words as a window or a session gives them; `clean` is how the body is read. */
export function readSkillWords(input: unknown, clean: (body: string) => string = manyLines): SkillWords {
  const { name, description, body } = fieldsOf(input);
  if (typeof name !== 'string' || !isAgentSkillName(name)) throw new Refusal('The name of a skill is in lower case letters, digits and dashes, 64 at most.');
  return {
    name,
    description: textOf(description, 'description of a skill', { max: AGENT_SKILL_DESCRIPTION_MAX, clean: (text) => oneLine(maskSecrets(text)) }),
    body: textOf(body, 'text of a skill', { max: AGENT_SKILL_BODY_MAX, clean }),
  };
}

/** Where a proposal comes from: a session, or the passage a question of the user quoted (learn.ts). */
const writtenFrom = (sessionId: string, quote: string) => ({ sourceSessionId: sessionId || null, ...(quote && { quote }) });

export class AgentSkillBook {
  readonly #deps: SkillDeps;

  constructor(deps: SkillDeps) {
    this.#deps = deps;
  }

  list(profileId: string): AgentSkill[] {
    return this.#select('profileId = ? ORDER BY name', profileId);
  }

  get(id: string): AgentSkill {
    const [skill] = this.#select('id = ?', id);
    if (!skill) throw new Refusal(NO_SKILL);
    return skill;
  }

  named(profileId: string, name: string): AgentSkill | null {
    return this.#select('profileId = ? AND name = ?', profileId, name)[0] ?? null;
  }

  /** Those a session is given: on, with the text the user approved. */
  inUse(profileId: string): AgentSkill[] {
    return this.list(profileId).filter((skill) => skill.on && isApproved(skill));
  }

  /** What the user writes is approved by writing it. With an id it changes that skill. */
  save(profileId: string, input: unknown): AgentSkill {
    const { id } = fieldsOf(input);
    const words = readSkillWords(input);
    const before = typeof id === 'string' && id ? this.get(id) : null;
    if (before && before.profileId !== profileId) throw new Refusal(NO_SKILL);
    const other = this.named(profileId, words.name);
    if (other && other.id !== before?.id) throw new Refusal('The agent has a skill with this name already.');
    const approved = { ...words, approvedHash: skillHash(words), updatedAt: this.#deps.now() };
    if (!before) return this.#insert({ ...this.#blank(profileId), ...approved, on: true });
    this.#update({ ...before, ...approved });
    return this.get(before.id);
  }

  /** A skill that is copied from somewhere else: it waits for the user, as a new one does. A taken name gets a number. */
  importOne(profileId: string, words: SkillWords, source: string): AgentSkill {
    const name = this.#freeName(profileId, words.name);
    const proposal = { ...words, name, sourceSessionId: null, at: this.#deps.now() };
    return this.#insert({ ...this.#blank(profileId), name, description: words.description, proposal, source });
  }

  #freeName(profileId: string, wanted: string): string {
    const taken = new Set(this.list(profileId).map((skill) => skill.name));
    if (!taken.has(wanted)) return wanted;
    let number = 2;
    while (taken.has(`${wanted.slice(0, 60)}-${number}`)) number += 1;
    return `${wanted.slice(0, 60)}-${number}`;
  }

  /**
   * The user's answer to what waits. `seen` is the words they read: a session may have put others in their place since.
   * One that is new and accepted is on; refused, it leaves nothing.
   */
  decide(id: string, accept: boolean, seen: unknown): AgentSkill {
    const skill = this.get(id);
    const { proposal } = skill;
    if (!proposal) throw new Refusal('No change of this skill waits.');
    const read = fieldsOf(seen);
    if (read.name !== proposal.name || read.description !== proposal.description || read.body !== proposal.body) throw new Refusal('This change is not the one you saw any more. Read it again.');
    if (accept) {
      const words = { name: proposal.name, description: proposal.description, body: proposal.body };
      const on = skill.approvedHash ? skill.on : true;
      this.#update({ ...skill, ...words, approvedHash: skillHash(words), on, proposal: null, updatedAt: this.#deps.now() });
    } else if (skill.approvedHash) this.#update({ ...skill, proposal: null });
    else this.remove(id);
    return skill;
  }

  setOn(id: string, on: boolean): AgentSkill {
    const skill = this.get(id);
    if (on && !isApproved(skill)) throw new Refusal('Approve this skill first.');
    this.#update({ ...skill, on, updatedAt: this.#deps.now() });
    return skill;
  }

  /** A session read it with the agent_skills tool; the other uses are counted by the activity index. */
  noteRead(id: string): void {
    this.#deps.db.prepare<[string, string]>('UPDATE agent_profile_skills SET used = used + 1, lastUsedAt = ? WHERE id = ?').run(this.#deps.now(), id);
  }

  remove(id: string): AgentSkill {
    const skill = this.get(id);
    this.#deps.db.prepare<[string]>('DELETE FROM agent_profile_skills WHERE id = ?').run(id);
    return skill;
  }

  /** A change of a skill, or a new one, that a session proposes; null when it says what the agent has already. */
  propose(profileId: string, sessionId: string, input: unknown, quote = ''): AgentSkill | null {
    const words = readSkillWords(input, (body) => maskSecrets(seenText(body)));
    const before = this.named(profileId, words.name);
    if (before && skillHash(before) === skillHash(words)) return null;
    const waiting = before?.proposal;
    if (waiting && skillHash(waiting) === skillHash(words)) return null;
    if (waiting && waiting.sourceSessionId !== sessionId) throw new Refusal('A change of this skill already waits for the user.');
    const proposal = { ...words, ...writtenFrom(sessionId, quote), at: this.#deps.now() };
    if (!before) return this.#insert({ ...this.#blank(profileId), name: words.name, description: words.description, proposal, source: 'session' });
    this.#update({ ...before, proposal });
    return this.get(before.id);
  }

  #blank(profileId: string): Stored {
    const at = this.#deps.now();
    return { id: this.#deps.newId(), profileId, name: '', description: '', body: '', on: false, approvedHash: '', proposal: null, used: 0, lastUsedAt: null, source: '', createdAt: at, updatedAt: at };
  }

  #select(where: string, ...args: string[]): AgentSkill[] {
    return this.#deps.db
      .prepare<string[], Row>(`SELECT ${NAMES} FROM agent_profile_skills WHERE ${where}`)
      .all(...args)
      .map(skillOf);
  }

  #insert(skill: Stored): AgentSkill {
    const values = COLUMNS.map((column) => `@${column}`).join(', ');
    this.#deps.db.prepare<[Row]>(`INSERT INTO agent_profile_skills (${NAMES}) VALUES (${values})`).run(this.#row(skill));
    return this.get(skill.id);
  }

  #update(skill: Stored): void {
    const set = COLUMNS.filter((column) => column !== 'id')
      .map((column) => `"${column}" = @${column}`)
      .join(', ');
    this.#deps.db.prepare<[Row]>(`UPDATE agent_profile_skills SET ${set} WHERE id = @id`).run(this.#row(skill));
  }

  #row(skill: Stored & { warnings?: string[] }): Row {
    const row = { ...skill, on: Number(skill.on), proposal: skill.proposal === null ? null : JSON.stringify(skill.proposal) };
    delete row.warnings;
    return row;
  }
}
