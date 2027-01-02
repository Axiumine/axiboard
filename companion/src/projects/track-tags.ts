// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { useMemo } from 'react';

import { trackTint } from './drawer';
import { useProjectTree } from './queries';

/** A session's track as its row shows it: the name, in the track's colours. */
export type TrackTag = { name: string; fg: string; bg: string };

/** The tag of every track of every project, by the track's id. */
export function useTrackTags(): ReadonlyMap<string, TrackTag> {
  const projects = useProjectTree().data?.projects;
  return useMemo(() => new Map((projects ?? []).flatMap((project) => project.tracks.map((track) => [track.id, { name: track.name, ...trackTint(project, track) }] as const))), [projects]);
}
