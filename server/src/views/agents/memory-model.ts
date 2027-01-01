// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// How the entries of a memory read: what is proposed first, since it waits for an answer, then what is in use.
import { isEvidenceNote, type AgentMemory } from '@axiboard/shared/agent-knowledge';
import { ALL, EVERYWHERE, memoryProjects, memoryRepositories, memoryStaleText, MEMORY_WITHOUT_SESSION, MEMORY_WORDS, REPOSITORY, repositoryLabel, scopeLabel } from '@axiboard/shared/agents-knowledge-memory';
import type { Choice } from '../../ui/contract';
import { plainText, type ListRow } from '../../ui/kit';
import { ageOf } from './reads';

/** What the words of an entry are said with. */
export interface MemoryNames {
  /** The names of the projects, by their ids. */
  readonly projects: ReadonlyMap<string, string>;
  readonly session: (sessionId: string) => string;
}

/** A row of the list: an entry, or the words over a part of it. */
export type MemoryItem = { readonly id: string; readonly heading: string } | { readonly id: string; readonly entry: AgentMemory };

function part(id: string, heading: string, entries: readonly AgentMemory[]): MemoryItem[] {
  return entries.length ? [{ id, heading }, ...entries.map((entry) => ({ id: entry.id, entry }))] : [];
}

export const memoryItems = ({ proposals, inUse }: { proposals: readonly AgentMemory[]; inUse: readonly AgentMemory[] }): MemoryItem[] => [...part('proposed', `${MEMORY_WORDS.proposals} · ${MEMORY_WORDS.proposalsMeta}`, proposals), ...part('in-use', `${MEMORY_WORDS.inUse} · ${MEMORY_WORDS.inUseMeta}`, inUse)];

/** What a proposal asks: a new entry, another text for one, or one gone. */
export function proposalText(entry: AgentMemory, entries: readonly AgentMemory[]): string {
  const old = entries.find((one) => one.id === entry.replaces);
  if (!old) return entry.removes ? `Remove: ${entry.text}` : entry.text;
  if (entry.removes) return `Remove: ${old.text}`;
  return `Change "${old.text}" to "${entry.text}"`;
}

export function scopeWords({ projectId, repository }: Pick<AgentMemory, 'projectId' | 'repository'>, projects: ReadonlyMap<string, string>): string {
  return repository === null ? scopeLabel(projectId, projects.get(projectId ?? '') ?? '') : repositoryLabel(repository);
}

const sourceWords = ({ sourceSessionId, by }: AgentMemory, { session }: MemoryNames): string => (sourceSessionId ? `from ${session(sourceSessionId)}` : MEMORY_WITHOUT_SESSION[by]);

export function memoryRow(entry: AgentMemory, entries: readonly AgentMemory[], names: MemoryNames): ListRow {
  // What the user wrote by hand needs no word of where it comes from.
  const from = entry.by === 'user' && !entry.sourceSessionId ? '' : sourceWords(entry, names);
  const detail = plainText([entry.kind, scopeWords(entry, names.projects), entry.stale ? `stale: ${entry.staleReason}` : '', from].filter(Boolean).join(' · '));
  if (entry.state === 'proposed') return { title: plainText(proposalText(entry, entries)), detail: `to approve · ${detail}`, mark: '?', tone: 'warning' };
  return { title: plainText(entry.text), detail, mark: entry.pinned ? '★' : '·', tone: entry.stale ? 'warning' : 'muted' };
}

const cited = (one: string): string => (isEvidenceNote(one) ? `- ${one}` : `- \`${one}\``);

/** Everything an entry says, for the page that decides on it. */
export function memoryText(entry: AgentMemory, entries: readonly AgentMemory[], names: MemoryNames): string {
  const about = [entry.kind, scopeWords(entry, names.projects), sourceWords(entry, names), ageOf(entry.updatedAt), entry.pinned ? 'pinned' : ''].filter(Boolean).join(' · ');
  const stale = entry.stale ? `**${memoryStaleText(entry.staleReason)}**\n\n` : '';
  const sources = entry.evidence.map(cited).join('\n');
  const evidence = sources ? `\n\nCites:\n${sources}` : '';
  return `${stale}${proposalText(entry, entries)}\n\n${about}${evidence}`;
}

/** What the list can be cut to: everything, what holds everywhere, a project or a repository that has an entry. */
export function filterChoices(entries: readonly AgentMemory[], projects: ReadonlyMap<string, string>): Choice[] {
  const keys = memoryRepositories(entries);
  return [{ id: ALL, title: 'All' }, { id: EVERYWHERE, title: 'Everywhere' }, ...memoryProjects(entries).map((id) => ({ id, title: scopeLabel(id, projects.get(id) ?? '') })), ...keys.map((key) => ({ id: `${REPOSITORY}${key}`, title: plainText(repositoryLabel(key, keys)) }))];
}
