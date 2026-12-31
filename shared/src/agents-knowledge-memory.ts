// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Memory tab of an agent: what the filter keeps, in which order, how full it is, the fields of an entry and the words.
//
// Shared with the phone app and Axiboard Server: no DOM, no Node.
import { isEvidenceNote } from './agent-knowledge';
import type { AgentMemory, AgentMemoryDraft, AgentMemoryKind } from './agent-knowledge';

/** A filter is every entry, those of everywhere, the id of a project, or `repository:` and the key of one. */
const ALL = 'all';
const EVERYWHERE = 'everywhere';
const REPOSITORY = 'repository:';

function isKept(entry: AgentMemory, filter: string): boolean {
  if (filter === ALL) return true;
  if (filter === EVERYWHERE) return entry.projectId === null && entry.repository === null;
  return filter.startsWith(REPOSITORY) ? entry.repository === filter.slice(REPOSITORY.length) : entry.projectId === filter;
}

/** The proposals oldest first, as they came; the entries in use pinned first, then the latest changed. */
function memoryShown(entries: readonly AgentMemory[], filter: string): { proposals: AgentMemory[]; inUse: AgentMemory[] } {
  const kept = entries.filter((entry) => isKept(entry, filter));
  const proposals = kept.filter((entry) => entry.state === 'proposed').sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  const inUse = kept.filter((entry) => entry.state === 'active').sort((a, b) => Number(b.pinned) - Number(a.pinned) || b.updatedAt.localeCompare(a.updatedAt));
  return { proposals, inUse };
}

/** The projects that have an entry, in the order they are met. */
const memoryProjects = (entries: readonly AgentMemory[]): string[] => [...new Set(entries.flatMap((entry) => (entry.projectId === null ? [] : [entry.projectId])))];

/** The repositories that have an entry. */
const memoryRepositories = (entries: readonly AgentMemory[]): string[] => [...new Set(entries.flatMap((entry) => entry.repository ?? []))];

const usedPercent = (used: number, budget: number): number => (budget > 0 ? Math.min(100, Math.round((used / budget) * 100)) : 0);

const MEMORY_KINDS: readonly AgentMemoryKind[] = ['fact', 'preference', 'lesson'];

type MemoryFields = Required<AgentMemoryDraft>;

/** The fields of a new entry, in the scope the list shows. */
function newFields(filter: string): MemoryFields {
  const repository = filter.startsWith(REPOSITORY) ? filter.slice(REPOSITORY.length) : null;
  const projectId = repository !== null || filter === ALL || filter === EVERYWHERE ? null : filter;
  return { text: '', kind: 'fact', projectId, repository, pinned: false, evidence: [] };
}

const fieldsOfEntry = ({ text, kind, projectId, repository, pinned, evidence }: AgentMemory): MemoryFields => ({ text, kind, projectId, repository, pinned, evidence: evidence.filter((one) => !isEvidenceNote(one)) });

/** What is typed in the field of the files and symbols, one item each. */
const citedOf = (typed: string): string[] =>
  typed
    .split(',')
    .map((one) => one.trim())
    .filter(Boolean);

/** The name of a project's scope; `name` is '' for one that is not found. */
const scopeLabel = (projectId: string | null, name: string): string => (projectId === null ? 'Everywhere' : name || 'A project that is gone');

const baseOf = (key: string): string => key.split(/[\\/]/).filter(Boolean).at(-1) ?? key;

/** 'Repository <name>', with its whole key when another of the list has the same name. */
function repositoryLabel(key: string, among: readonly string[] = []): string {
  const name = baseOf(key);
  const isShared = among.some((other) => other !== key && baseOf(other) === name);
  return isShared ? `Repository ${name} (${key})` : `Repository ${name}`;
}

/** Where an entry with no session behind it comes from. */
const MEMORY_WITHOUT_SESSION: Readonly<Record<AgentMemory['by'], string>> = { user: 'from you', session: 'from a session', learn: 'drafted by Axiboard' };

const MEMORY_WORDS = {
  proposals: 'Proposed by its sessions',
  proposalsMeta: 'nothing is used until you accept it',
  inUse: 'In use',
  inUseMeta: 'given to every new session',
  empty: 'Nothing to remember here yet. Add writes an entry; its sessions can propose more.',
  kept: 'An entry you remove or change stays as it was in the sessions already open.',
  discard: 'Discard what you wrote of this memory?',
  cites: 'Files and symbols it cites, separated by commas (optional)',
  moveNote: 'Everyone who works in the folder reads it. It is not committed for you.',
  move: 'Write and remove from memory',
  deleteTitle: 'Delete this memory?',
  deleteNote: 'Sessions already open keep it.',
  verifyNote: 'Give this memory to sessions as a fact anyway?',
} as const;

/** Under the title of the references that are no longer valid, in a project's activity. */
const INVALID_REFERENCES_HINT = 'Cited in the instruction files of the project and by its agents, and not there any more.';

const memoryStaleText = (reason: string): string => ['No longer valid', reason].filter(Boolean).join(', ') + ': not given to sessions as a fact';

export type { MemoryFields };

export { ALL, EVERYWHERE, REPOSITORY, memoryShown, memoryProjects, memoryRepositories, usedPercent, MEMORY_KINDS, newFields, fieldsOfEntry, citedOf, scopeLabel, repositoryLabel, MEMORY_WITHOUT_SESSION, MEMORY_WORDS, memoryStaleText, INVALID_REFERENCES_HINT };
