// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The project's Settings tab: its choices and questions are shared with Axiboard Server
// (shared/src/project-questions.ts); the track colors are the phone's.

import type { Project, Track } from './model';

export * from '@axiboard/shared/project-questions';

/** The same hue the desktop gives a project, from its id. */
export function projectHue(id: string): number {
  let h = 0;
  for (let i = 0; i < String(id).length; i++) h = (h * 31 + String(id).charCodeAt(i)) >>> 0;
  return h % 360;
}

/**
 * One color per track, spread around the wheel from the project's own hue so
 * two tracks in a project never share one.
 */
export function trackColor(project: Pick<Project, 'id' | 'tracks'>, track: Pick<Track, 'id'>): string {
  const index = Math.max(
    0,
    project.tracks.findIndex((t) => t.id === track.id),
  );
  const h = Math.round((projectHue(project.id) + 40 + index * 137.5) % 360);
  return `hsl(${h}, 78%, 72%)`;
}
