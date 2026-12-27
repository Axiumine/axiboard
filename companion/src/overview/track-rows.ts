// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import type { Project, Track } from '@/projects/model';
import type { Session } from '@/sessions/model';

// Which tracks of a project, and which of their sessions, its Overview has room for: General first, then the tracks at work
// and the finished ones, as on the desktop. Each row is whole, and what has no room is counted.

/** The latest sessions of a track there is room for before it says how many more there are. */
const MOST_OF_A_TRACK = 4;

export type TrackGroup = {
  /** Null for the sessions of no track. */
  track: Track | null;
  /** All of them, the latest first and those set aside until later after the others. */
  sessions: Session[];
};

export type ShownTrack = TrackGroup & { shown: Session[] };

const timeOf = ({ modified, created }: Session): number => Date.parse(modified || created || '') || 0;

/** `later` holds the sessions set aside, by id. */
export function trackGroups(project: Project, later: Readonly<Record<string, unknown>>): TrackGroup[] {
  const isAside = ({ sessionId }: Session): number => Number(Object.hasOwn(later, sessionId));
  const groupOf = (track: Track | null): TrackGroup => ({
    track,
    sessions: (track ?? project).sessions.filter(({ archived }) => !archived).sort((a, b) => isAside(a) - isAside(b) || timeOf(b) - timeOf(a)),
  });
  const isDone = (track: Track) => track.status === 'done';
  return [groupOf(null), ...project.tracks.filter((track) => !isDone(track)).map(groupOf), ...project.tracks.filter(isDone).map(groupOf)];
}

/** The groups that fit from the first, over a foot that is always there, and how many sessions are in none of them. */
export function placeTracks(groups: readonly TrackGroup[], room: number, { head, row, foot }: { head: number; row: number; foot: number }): { shown: ShownTrack[]; more: number } {
  let left = room - foot;
  const shown: ShownTrack[] = [];
  for (const group of groups) {
    // Of a finished track there is only its name, as on the desktop.
    const wanted = group.track?.status === 'done' ? 0 : Math.min(MOST_OF_A_TRACK, group.sessions.length);
    const count = Math.min(wanted, Math.floor((left - head) / row));
    // A name with no room for any of its sessions says less than the count.
    if (left < head || (wanted > 0 && count < 1)) break;
    left -= head + count * row;
    shown.push({ ...group, shown: group.sessions.slice(0, count) });
  }
  const all = groups.reduce((sum, { sessions }) => sum + sessions.length, 0);
  return { shown, more: all - shown.reduce((sum, group) => sum + group.shown.length, 0) };
}
