// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Which agents have worked on the files of a session: they come first where one is chosen. It is how often, not how
// well.
import type { AgentProfileRow } from '../../../../shared/src/agent-profile';

export type Experience = Readonly<Record<string, number>>;

export async function readExperience(sessionId: string | undefined): Promise<Experience> {
  if (!sessionId) return {};
  try {
    const found = await window.api.getAgentExperience(sessionId);
    return 'error' in found ? {} : found;
  } catch {
    // The agents stay in the user's order.
    return {};
  }
}

/** The agents with the most sessions on these files first; the others keep their order. */
export const experiencedFirst = (agents: readonly AgentProfileRow[], experience: Experience): AgentProfileRow[] => agents.toSorted((a, b) => (experience[b.id] ?? 0) - (experience[a.id] ?? 0));

export function experienceNote(experience: Experience, id: string): string {
  const count = experience[id] ?? 0;
  if (!count) return '';
  return count === 1 ? '1 session on these files' : `${count} sessions on these files`;
}
