// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// How the memory of an agent is shown: what the filter keeps, in which order, and how full it is.
import type { AgentMemory } from '../../../../shared/src/agent-knowledge';

/** A filter is every entry, those of everywhere, the id of a project, or `repository:` and the key of one. */
export const ALL = 'all';
export const EVERYWHERE = 'everywhere';
export const REPOSITORY = 'repository:';

function isKept(entry: AgentMemory, filter: string): boolean {
  if (filter === ALL) return true;
  if (filter === EVERYWHERE) return entry.projectId === null && entry.repository === null;
  return filter.startsWith(REPOSITORY) ? entry.repository === filter.slice(REPOSITORY.length) : entry.projectId === filter;
}

/** The proposals oldest first, as they came; the entries in use pinned first, then the latest changed. */
export function memoryShown(entries: readonly AgentMemory[], filter: string): { proposals: AgentMemory[]; inUse: AgentMemory[] } {
  const kept = entries.filter((entry) => isKept(entry, filter));
  const proposals = kept.filter((entry) => entry.state === 'proposed').sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  const inUse = kept.filter((entry) => entry.state === 'active').sort((a, b) => Number(b.pinned) - Number(a.pinned) || b.updatedAt.localeCompare(a.updatedAt));
  return { proposals, inUse };
}

/** The projects that have an entry, in the order they are met. */
export const memoryProjects = (entries: readonly AgentMemory[]): string[] => [...new Set(entries.flatMap((entry) => (entry.projectId === null ? [] : [entry.projectId])))];

/** The repositories that have an entry. */
export const memoryRepositories = (entries: readonly AgentMemory[]): string[] => [...new Set(entries.flatMap((entry) => entry.repository ?? []))];

export const usedPercent = (used: number, budget: number): number => (budget > 0 ? Math.min(100, Math.round((used / budget) * 100)) : 0);
