// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// How the entries of a memory read: the proposals first, since they wait for an answer.
import type { AgentMemory } from '@axiboard/shared/agent-knowledge';
import type { ListRow } from '../../ui/kit';

export const proposalsFirst = (entries: readonly AgentMemory[]): AgentMemory[] => [...entries].sort((a, b) => Number(b.state === 'proposed') - Number(a.state === 'proposed') || Number(b.pinned) - Number(a.pinned));

/** What a proposal asks: a new entry, another text for one, or one gone. */
export function proposalText(entry: AgentMemory, entries: readonly AgentMemory[]): string {
  const old = entries.find((one) => one.id === entry.replaces);
  if (!old) return entry.text;
  if (entry.removes) return `Remove: ${old.text}`;
  return `Change "${old.text}" to "${entry.text}"`;
}

export function memoryRow(entry: AgentMemory, entries: readonly AgentMemory[], projects: ReadonlyMap<string, string>): ListRow {
  const elsewhere = entry.repository ? 'a repository' : 'Everywhere';
  const where = entry.projectId ? (projects.get(entry.projectId) ?? 'a project') : elsewhere;
  const detail = [entry.kind, where, entry.stale ? `stale: ${entry.staleReason}` : '', entry.by === 'user' ? '' : `by ${entry.by}`].filter(Boolean).join(' · ');
  if (entry.state === 'proposed') return { title: proposalText(entry, entries), detail: `to approve · ${detail}`, mark: '?', tone: 'warning' };
  return { title: entry.text, detail, mark: entry.pinned ? '★' : '·', tone: entry.stale ? 'warning' : 'muted' };
}

/** Everything an entry says, for the page that decides on it. */
export function memoryText(entry: AgentMemory, entries: readonly AgentMemory[]): string {
  const sources = entry.evidence.map((one) => `- ${one}`).join('\n');
  const evidence = sources ? `\n\nFrom:\n${sources}` : '';
  return `${proposalText(entry, entries)}${evidence}`;
}
