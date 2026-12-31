// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The sessions of a project and of its tracks, as the project helpers (helpers.ts) list them.
import { maybe } from '../../../common/maybe';
import type { PProject, PSession } from './types';

/** The sessions of a project or of a track: main may have sent it none. */
export function sessionsIn(holder: { sessions?: PSession[] } | undefined): PSession[] {
  return maybe(holder?.sessions) || [];
}

/** The sessions of a project or, with a `trackKey`, of one of its tracks ('general' for none). */
export function sessionsUnder(full: PProject, trackKey: string | null): PSession[] {
  if (trackKey === 'general') return sessionsIn(full);
  const tracks = full.tracks || [];
  if (trackKey === null) return [...sessionsIn(full), ...tracks.flatMap(sessionsIn)];
  return sessionsIn(tracks.find((t) => t.id === trackKey));
}
