// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Which agents have worked on the files of a session: they come first where one is chosen. It is how often, not how
// well.
import type { Experience } from '../../../../shared/src/agents-quality-checks';

export { experiencedFirst, experienceNote, type Experience } from '../../../../shared/src/agents-quality-checks';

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
