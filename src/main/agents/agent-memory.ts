// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The memory of the agents. Only the user makes an entry that is used. What comes from a session is a proposal (a new
// entry, a change of one or its removal) that waits for the user, always in the session's own project: no proposal
// touches a pinned entry, or one that holds everywhere.

import type Database from 'better-sqlite3';
import { AGENT_MEMORY_BUDGET, AGENT_MEMORY_TEXT_MAX, type AgentMemory, type AgentMemoryKind } from '../../../shared/src/agent-knowledge';
import { fieldsOf } from '../../common/unknown-values';
import { Refusal } from '../session-control-messages';
import { maskSecrets, oneLine, sameWords, textOf } from './knowledge-text';

const KINDS: readonly AgentMemoryKind[] = ['fact', 'preference', 'lesson'];
const NO_ENTRY = 'There is no such memory.';
const COLUMNS = ['id', 'profileId', 'projectId', 'kind', 'text', 'state', 'replaces', 'removes', 'pinned', 'by', 'sourceSessionId', 'evidence', 'stale', 'createdAt', 'updatedAt'];
const NAMES = COLUMNS.map((column) => `"${column}"`).join(', ');

type Row = Omit<AgentMemory, 'removes' | 'pinned' | 'stale' | 'evidence'> & { removes: number; pinned: number; stale: number; evidence: string };

export interface MemoryDeps {
  db: Database.Database;
  projectExists(projectId: string): boolean;
  now(): string;
  newId(): string;
}

/** What a session proposes, of its agent and of its project. */
export interface MemoryProposal {
  profileId: string;
  projectId: string;
  sessionId: string;
}

const entryOf = (row: Row): AgentMemory => ({ ...row, removes: row.removes === 1, pinned: row.pinned === 1, stale: row.stale === 1, evidence: JSON.parse(row.evidence) as string[] });

const rowOf = (entry: AgentMemory): Row => ({ ...entry, removes: Number(entry.removes), pinned: Number(entry.pinned), stale: Number(entry.stale), evidence: JSON.stringify(entry.evidence) });

const cleanText = (value: unknown): string => textOf(value, 'text of a memory', { max: AGENT_MEMORY_TEXT_MAX, clean: (text) => oneLine(maskSecrets(text)) });

function kindOf(value: unknown): AgentMemoryKind {
  const kind = KINDS.find((one) => one === (value ?? 'fact'));
  if (kind === undefined) throw new Refusal('A memory is a fact, a preference or a lesson.');
  return kind;
}

export class AgentMemoryBook {
  readonly budget = AGENT_MEMORY_BUDGET;
  readonly #deps: MemoryDeps;

  constructor(deps: MemoryDeps) {
    this.#deps = deps;
  }

  /** Every entry of an agent, proposals too: the latest first. */
  list(profileId: string): AgentMemory[] {
    return this.#select('profileId = ? ORDER BY pinned DESC, updatedAt DESC, id', profileId);
  }

  get(id: string): AgentMemory {
    const [entry] = this.#select('id = ?', id);
    if (!entry) throw new Refusal(NO_ENTRY);
    return entry;
  }

  /** The entries in use everywhere and in this project, in the order they enter the context. */
  inUse(profileId: string, projectId: string | null): AgentMemory[] {
    return this.#select("profileId = ? AND state = 'active' AND stale = 0 AND (projectId IS NULL OR projectId = ?) ORDER BY pinned DESC, updatedAt DESC, id", profileId, projectId);
  }

  /** How much of the budget the fullest context takes: what holds everywhere and the largest project. */
  used(entries: readonly AgentMemory[]): number {
    const sizes = new Map<string | null, number>();
    for (const { projectId, text, state, stale } of entries) if (state === 'active' && !stale) sizes.set(projectId, (sizes.get(projectId) ?? 0) + text.length);
    const everywhere = sizes.get(null) ?? 0;
    sizes.delete(null);
    return everywhere + Math.max(0, ...sizes.values());
  }

  /** An entry the user writes: used at once. */
  add(profileId: string, input: unknown): AgentMemory {
    const { text, kind, projectId, pinned } = fieldsOf(input);
    const scope = this.#scope(projectId);
    const entry = { ...this.#blank(profileId, scope), kind: kindOf(kind), text: cleanText(text), pinned: pinned === true, state: 'active' as const, by: 'user' as const };
    this.#refuseSame(entry);
    return this.#insert(entry);
  }

  /** The user's change of an entry, or of a proposal before accepting it. */
  change(id: string, input: unknown): AgentMemory {
    const before = this.get(id);
    const { text, kind, projectId, pinned } = fieldsOf(input);
    const after: AgentMemory = {
      ...before,
      ...(text !== undefined && { text: cleanText(text) }),
      ...(kind !== undefined && { kind: kindOf(kind) }),
      ...(projectId !== undefined && { projectId: this.#scope(projectId) }),
      ...(typeof pinned === 'boolean' && { pinned }),
      updatedAt: this.#deps.now(),
    };
    this.#update(after);
    return after;
  }

  /** The user's yes or no to a proposal. */
  decide(id: string, accept: boolean): AgentMemory {
    const proposal = this.get(id);
    if (proposal.state !== 'proposed') throw new Refusal('This memory is in use already.');
    this.#deps.db.transaction(() => {
      if (accept) this.#accept(proposal);
      else this.#delete(id);
    })();
    return proposal;
  }

  /** The user removes an entry, with what waits to change it. */
  remove(id: string): AgentMemory {
    const entry = this.get(id);
    this.#deps.db.transaction(() => {
      this.#deps.db.prepare<[string]>('DELETE FROM agent_profile_memory WHERE replaces = ?').run(id);
      this.#delete(id);
    })();
    return entry;
  }

  /** A new entry a session proposes; null when the agent has it already, in use or waiting. */
  propose(from: MemoryProposal, input: { text: unknown; kind?: unknown }): AgentMemory | null {
    const entry = { ...this.#proposal(from), kind: kindOf(input.kind), text: cleanText(input.text) };
    return this.#sameAs(entry) ? null : this.#insert(entry);
  }

  /** A session proposes another text for an entry of its project; null when that change waits already. */
  proposeChange(from: MemoryProposal, targetId: string, input: { text: unknown; kind?: unknown }): AgentMemory | null {
    const target = this.#changeable(from, targetId);
    const entry = { ...this.#proposal(from), replaces: target.id, kind: input.kind === undefined ? target.kind : kindOf(input.kind), text: cleanText(input.text) };
    if (sameWords(entry.text) === sameWords(target.text) && entry.kind === target.kind) return null;
    return this.#waits(target.id, entry.text) ? null : this.#insert(entry);
  }

  /** A session proposes to remove an entry of its project; null when that waits already. */
  proposeRemoval(from: MemoryProposal, targetId: string): AgentMemory | null {
    const target = this.#changeable(from, targetId);
    const entry = { ...this.#proposal(from), replaces: target.id, removes: true, kind: target.kind, text: target.text };
    return this.#waits(target.id, null) ? null : this.#insert(entry);
  }

  #changeable({ profileId, projectId }: MemoryProposal, id: string): AgentMemory {
    const target = this.get(id);
    if (target.profileId !== profileId || target.state !== 'active') throw new Refusal(NO_ENTRY);
    if (target.pinned) throw new Refusal('This memory is pinned: only the user changes it.');
    if (target.projectId !== projectId) throw new Refusal('This memory is not of this project: only the user changes it.');
    return target;
  }

  /** Whether a change (with a text) or a removal (with null) of the entry waits already. */
  #waits(targetId: string, text: string | null): boolean {
    return this.#select('replaces = ?', targetId).some((other) => (text === null ? other.removes : !other.removes && sameWords(other.text) === sameWords(text)));
  }

  #accept(proposal: AgentMemory): void {
    const [target] = proposal.replaces === null ? [] : this.#select('id = ?', proposal.replaces);
    const updatedAt = this.#deps.now();
    if (proposal.removes) {
      if (target) this.#delete(target.id);
      this.#delete(proposal.id);
    } else if (target) {
      const { text, kind, by, sourceSessionId } = proposal;
      this.#update({ ...target, text, kind, by, sourceSessionId, stale: false, updatedAt });
      this.#delete(proposal.id);
    } else this.#update({ ...proposal, state: 'active', replaces: null, updatedAt });
  }

  #scope(value: unknown): string | null {
    if (value === undefined || value === null) return null;
    if (typeof value !== 'string' || !this.#deps.projectExists(value)) throw new Refusal('There is no such project.');
    return value;
  }

  #sameAs({ profileId, projectId, text }: AgentMemory): boolean {
    const words = sameWords(text);
    return this.#select('profileId = ? AND (projectId IS NULL OR projectId = ?) AND removes = 0', profileId, projectId).some((other) => sameWords(other.text) === words);
  }

  #refuseSame(entry: AgentMemory): void {
    if (this.#sameAs(entry)) throw new Refusal('The agent has this memory already, in use or waiting.');
  }

  #proposal({ profileId, projectId, sessionId }: MemoryProposal): AgentMemory {
    return { ...this.#blank(profileId, projectId), by: 'session', sourceSessionId: sessionId };
  }

  #blank(profileId: string, projectId: string | null): AgentMemory {
    const at = this.#deps.now();
    return { id: this.#deps.newId(), profileId, projectId, kind: 'fact', text: '', state: 'proposed', replaces: null, removes: false, pinned: false, by: 'user', sourceSessionId: null, evidence: [], stale: false, createdAt: at, updatedAt: at };
  }

  #select(where: string, ...args: (string | null)[]): AgentMemory[] {
    return this.#deps.db
      .prepare<(string | null)[], Row>(`SELECT ${NAMES} FROM agent_profile_memory WHERE ${where}`)
      .all(...args)
      .map(entryOf);
  }

  #insert(entry: AgentMemory): AgentMemory {
    const values = COLUMNS.map((column) => `@${column}`).join(', ');
    this.#deps.db.prepare<[Row]>(`INSERT INTO agent_profile_memory (${NAMES}) VALUES (${values})`).run(rowOf(entry));
    return entry;
  }

  #update(entry: AgentMemory): void {
    const set = COLUMNS.filter((column) => column !== 'id')
      .map((column) => `"${column}" = @${column}`)
      .join(', ');
    this.#deps.db.prepare<[Row]>(`UPDATE agent_profile_memory SET ${set} WHERE id = @id`).run(rowOf(entry));
  }

  #delete(id: string): void {
    this.#deps.db.prepare<[string]>('DELETE FROM agent_profile_memory WHERE id = ?').run(id);
  }
}
