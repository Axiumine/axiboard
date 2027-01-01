// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The memory of the agents. Only the user makes an entry that is used. What comes from a session is a proposal (a new
// entry, a change of one or its removal) that waits for the user, always in the session's own project: no proposal
// touches a pinned entry, or one that holds everywhere.

import type Database from 'better-sqlite3';
import { AGENT_EVIDENCE_MAX, AGENT_EVIDENCE_TEXT_MAX, AGENT_MEMORY_BUDGET, AGENT_MEMORY_TEXT_MAX, isEvidenceNote, type AgentMemory, type AgentMemoryKind } from '../../../shared/src/agent-knowledge';
import { fieldsOf, isList } from '../../common/unknown-values';
import { Refusal } from '../session-control-messages';
import { maskSecrets, oneLine, sameWords, textOf } from './knowledge-text';

const KINDS: readonly AgentMemoryKind[] = ['fact', 'preference', 'lesson'];
const NO_ENTRY = 'There is no such memory.';
const COLUMNS = ['id', 'profileId', 'projectId', 'kind', 'text', 'state', 'replaces', 'removes', 'pinned', 'by', 'sourceSessionId', 'evidence', 'stale', 'repository', 'staleReason', 'createdAt', 'updatedAt'];
const NAMES = COLUMNS.map((column) => `"${column}"`).join(', ');

type Row = Omit<AgentMemory, 'removes' | 'pinned' | 'stale' | 'evidence'> & { removes: number; pinned: number; stale: number; evidence: string };

export interface MemoryDeps {
  db: Database.Database;
  projectExists(projectId: string): boolean;
  /** The repositories of a project, and whether a key is one of a project's (repository-key.ts). */
  repositories: { keysOf(projectId: string): string[]; all(): readonly { key: string; projectIds: readonly string[] }[] };
  now(): string;
  newId(): string;
}

/** What a session proposes, of its agent and of its project. */
export interface MemoryProposal {
  profileId: string;
  projectId: string;
  sessionId: string;
}

interface LearntFrom {
  profileId: string;
  projectId: string | null;
  sessionId: string | null;
  /** 'quote: <the passage>' or 'source: <the part>': with the space, so that neither is taken for a file to check. */
  evidence: string[];
  isAccepted?: boolean;
}

const entryOf = (row: Row): AgentMemory => ({ ...row, removes: row.removes === 1, pinned: row.pinned === 1, stale: row.stale === 1, evidence: JSON.parse(row.evidence) as string[] });

const rowOf = (entry: AgentMemory): Row => ({ ...entry, removes: Number(entry.removes), pinned: Number(entry.pinned), stale: Number(entry.stale), evidence: JSON.stringify(entry.evidence) });

function evidenceOf(value: unknown): string[] {
  if (value === undefined || value === null) return [];
  if (!isList(value) || value.length > AGENT_EVIDENCE_MAX) throw new Refusal(`A memory cites at most ${AGENT_EVIDENCE_MAX} files and symbols.`);
  return [...new Set(value.map((one) => textOf(one, 'file or symbol of a memory', { max: AGENT_EVIDENCE_TEXT_MAX })))];
}

/** What an entry is counted with: its project, its repository, or '' for everywhere. */
function scopeKey(projectId: string | null, repository: string | null): string {
  if (projectId !== null) return `p:${projectId}`;
  return repository === null ? '' : `r:${repository}`;
}

const cleanText = (value: unknown): string => textOf(value, 'text of a memory', { max: AGENT_MEMORY_TEXT_MAX, clean: (text) => oneLine(maskSecrets(text)) });

function kindOf(value: unknown): AgentMemoryKind {
  const kind = KINDS.find((one) => one === (value ?? 'fact'));
  if (kind === undefined) throw new Refusal('A memory is a fact, a preference or a lesson.');
  return kind;
}

/** Whether another place is asked for. The one an entry has is not checked again: what it names may be on another computer. */
const isMoved = (before: AgentMemory, projectId: unknown, repository: unknown): boolean => (projectId !== undefined || repository !== undefined) && ((projectId ?? null) !== before.projectId || (repository ?? null) !== before.repository);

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

  /** The entries in use everywhere, in this project and of its repositories, in the order they enter the context. */
  inUse(profileId: string, projectId: string | null): AgentMemory[] {
    const keys = projectId === null ? [] : this.#deps.repositories.keysOf(projectId);
    const scope = '(projectId = ? OR (projectId IS NULL AND (repository IS NULL OR repository IN (SELECT value FROM json_each(?)))))';
    return this.#select(`profileId = ? AND state = 'active' AND stale = 0 AND ${scope} ORDER BY pinned DESC, updatedAt DESC, id`, profileId, projectId, JSON.stringify(keys));
  }

  /** How much of the budget the fullest context takes: what holds everywhere and the largest project with its repositories. */
  used(entries: readonly AgentMemory[]): number {
    const sizes = new Map<string, number>();
    const sizeOf = (key: string): number => sizes.get(key) ?? 0;
    for (const { projectId, repository, text, state, stale } of entries) {
      if (state !== 'active' || stale) continue;
      const key = scopeKey(projectId, repository);
      sizes.set(key, sizeOf(key) + text.length);
    }
    // A project counts with its repositories, also when none of its own entries is there.
    const alone = [...sizes.keys()].filter((key) => key.startsWith('r:')).map(sizeOf);
    const inProjects = this.#projectsOf([...sizes.keys()]).map((id) => this.#deps.repositories.keysOf(id).reduce((sum, repository) => sum + sizeOf(`r:${repository}`), sizeOf(`p:${id}`)));
    return sizeOf('') + Math.max(0, ...alone, ...inProjects);
  }

  /** The projects that get one of these scopes: its own, or that of one of their repositories. */
  #projectsOf(scopes: readonly string[]): string[] {
    const own = scopes.filter((key) => key.startsWith('p:')).map((key) => key.slice(2));
    if (!scopes.some((key) => key.startsWith('r:'))) return own;
    const linked = this.#deps.repositories.all().flatMap(({ key, projectIds }) => (scopes.includes(`r:${key}`) ? projectIds : []));
    return [...new Set([...own, ...linked])];
  }

  /** An entry the user writes: used at once. */
  add(profileId: string, input: unknown): AgentMemory {
    const { text, kind, projectId, repository, pinned, evidence } = fieldsOf(input);
    const scope = this.#scope(projectId, repository);
    const words = { kind: kindOf(kind), text: cleanText(text), evidence: evidenceOf(evidence) };
    const entry = { ...this.#blank(profileId, scope.projectId), ...words, repository: scope.repository, pinned: pinned === true, state: 'active' as const, by: 'user' as const };
    this.#refuseSame(entry);
    return this.#insert(entry);
  }

  /** An entry that comes with an imported agent: it waits for the user. Without a place it holds everywhere. */
  offer(profileId: string, { text, kind, projectId = null, repository = null }: { text: unknown; kind?: unknown } & Partial<Pick<AgentMemory, 'projectId' | 'repository'>>): AgentMemory {
    return this.#insert({ ...this.#blank(profileId, projectId), repository, kind: kindOf(kind), text: cleanText(text) });
  }

  /** An entry of an agent that comes back as it was, in the state it had. Its session is not on this computer. */
  bringBack(profileId: string, entry: Omit<AgentMemory, 'id' | 'profileId' | 'sourceSessionId'>, ignored: readonly string[]): AgentMemory {
    const back = this.#insert({ ...entry, id: this.#deps.newId(), profileId, sourceSessionId: null });
    this.setIgnored(back.id, ignored);
    return back;
  }

  /** The user's change of an entry, or of a proposal before accepting it. */
  change(id: string, input: unknown): AgentMemory {
    const before = this.get(id);
    const { text, kind, projectId, repository, pinned, evidence } = fieldsOf(input);
    const after: AgentMemory = {
      ...before,
      ...(text !== undefined && { text: cleanText(text) }),
      ...(kind !== undefined && { kind: kindOf(kind) }),
      ...(isMoved(before, projectId, repository) && this.#scope(projectId, repository)),
      ...(evidence !== undefined && { evidence: [...evidenceOf(evidence), ...before.evidence.filter(isEvidenceNote)] }),
      ...(typeof pinned === 'boolean' && { pinned }),
      updatedAt: this.#deps.now(),
    };
    // What it cites may be other now: it is looked at again, with nothing the user passed over.
    const cites = (entry: AgentMemory): string => JSON.stringify([entry.text, entry.evidence, entry.projectId, entry.repository]);
    if (cites(after) === cites(before)) this.#update(after);
    else {
      this.#update({ ...after, stale: false, staleReason: '' });
      this.setIgnored(id, []);
    }
    return this.get(id);
  }

  /** What is no longer there of an entry; '' when all is. Its place in the lists stays. */
  setStale(id: string, reason: string): void {
    this.#deps.db.prepare<[number, string, string]>('UPDATE agent_profile_memory SET stale = ?, staleReason = ? WHERE id = ?').run(Number(reason !== ''), reason, id);
  }

  /** The references of an entry the user said to pass over, as `kind:value`. */
  ignoredOf(id: string): string[] {
    const row = this.#deps.db.prepare<[string], { ignored: string }>('SELECT ignored FROM agent_profile_memory WHERE id = ?').get(id);
    return row ? (JSON.parse(row.ignored) as string[]) : [];
  }

  setIgnored(id: string, references: readonly string[]): void {
    this.#deps.db.prepare<[string, string]>('UPDATE agent_profile_memory SET ignored = ? WHERE id = ?').run(JSON.stringify(references), id);
  }

  /** The user's yes or no to a proposal. */
  decide(id: string, accept: boolean): AgentMemory {
    const proposal = this.get(id);
    if (proposal.state !== 'proposed') throw new Refusal('This memory is in use already.');
    this.#deps.db
      .transaction(() => {
        if (accept) this.#accept(proposal);
        else this.#delete(id);
      })
      .immediate(); // a change of an entry reads it before it writes
    return proposal;
  }

  /** The user removes an entry, with what waits to change it. */
  remove(id: string): AgentMemory {
    const entry = this.get(id);
    this.#deps.db.transaction(() => this.#deleteWithChanges(id))();
    return entry;
  }

  /** A new entry a session proposes; null when the agent has it already, in use or waiting. */
  propose(from: MemoryProposal, input: { text: unknown; kind?: unknown; evidence?: unknown }): AgentMemory | null {
    const entry = { ...this.#proposal(from), kind: kindOf(input.kind), text: cleanText(input.text), evidence: evidenceOf(input.evidence) };
    return this.#sameAs(entry) ? null : this.#insert(entry);
  }

  /**
   * An entry a model wrote for a question of the user (learn.ts), with where it comes from: a proposal, or in use when
   * the user ticked it. null when the agent has it already.
   */
  learnt(from: LearntFrom, input: { text: unknown; kind: AgentMemoryKind }): AgentMemory | null {
    const { profileId, projectId, sessionId, evidence, isAccepted = false } = from;
    const blank = { ...this.#blank(profileId, null), ...this.#scope(projectId, null) };
    const entry: AgentMemory = { ...blank, kind: input.kind, text: cleanText(input.text), by: 'learn', state: isAccepted ? 'active' : 'proposed', sourceSessionId: sessionId, evidence };
    return this.#sameAs(entry) ? null : this.#insert(entry);
  }

  /** A session proposes another text for an entry of its project; null when that change waits already. */
  proposeChange(from: MemoryProposal, targetId: string, input: { text: unknown; kind?: unknown; evidence?: unknown }): AgentMemory | null {
    const target = this.#changeable(from, targetId);
    const words = { kind: input.kind === undefined ? target.kind : kindOf(input.kind), text: cleanText(input.text), evidence: input.evidence === undefined ? target.evidence : evidenceOf(input.evidence) };
    const entry = { ...this.#proposal(from), ...words, replaces: target.id };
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
    const updatedAt = this.#deps.now();
    if (proposal.replaces === null) this.#update({ ...proposal, state: 'active', updatedAt });
    else if (proposal.removes) this.#deleteWithChanges(proposal.replaces);
    else {
      const target = this.get(proposal.replaces);
      const { text, kind, by, sourceSessionId, evidence } = proposal;
      this.#update({ ...target, text, kind, by, sourceSessionId, evidence, stale: false, staleReason: '', updatedAt });
      this.setIgnored(target.id, []);
      this.#delete(proposal.id);
    }
  }

  /** A repository holds in every project that has its folder: an entry of one is in no project. */
  #scope(project: unknown, repository: unknown): Pick<AgentMemory, 'projectId' | 'repository'> {
    if (typeof repository === 'string' && repository !== '') {
      if (!this.#deps.repositories.all().some((one) => one.key === repository)) throw new Refusal('There is no such repository.');
      return { projectId: null, repository };
    }
    if (project === undefined || project === null) return { projectId: null, repository: null };
    if (typeof project !== 'string' || !this.#deps.projectExists(project)) throw new Refusal('There is no such project.');
    return { projectId: project, repository: null };
  }

  #sameAs({ profileId, projectId, repository, text }: AgentMemory): boolean {
    const words = sameWords(text);
    const scope = '((projectId IS NULL AND repository IS NULL) OR (projectId IS ? AND repository IS ?))';
    return this.#select(`profileId = ? AND ${scope} AND removes = 0`, profileId, projectId, repository).some((other) => sameWords(other.text) === words);
  }

  #refuseSame(entry: AgentMemory): void {
    if (this.#sameAs(entry)) throw new Refusal('The agent has this memory already, in use or waiting.');
  }

  #proposal({ profileId, projectId, sessionId }: MemoryProposal): AgentMemory {
    return { ...this.#blank(profileId, projectId), by: 'session', sourceSessionId: sessionId };
  }

  #blank(profileId: string, projectId: string | null): AgentMemory {
    const at = this.#deps.now();
    return { id: this.#deps.newId(), profileId, projectId, kind: 'fact', text: '', state: 'proposed', replaces: null, removes: false, pinned: false, by: 'user', sourceSessionId: null, evidence: [], stale: false, repository: null, staleReason: '', createdAt: at, updatedAt: at };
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

  /** The entry and what waits to change it: the proposals die with what they are about. */
  #deleteWithChanges(id: string): void {
    this.#deps.db.prepare<[string]>('DELETE FROM agent_profile_memory WHERE replaces = ?').run(id);
    this.#delete(id);
  }

  #delete(id: string): void {
    this.#deps.db.prepare<[string]>('DELETE FROM agent_profile_memory WHERE id = ?').run(id);
  }
}
