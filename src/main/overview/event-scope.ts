// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Which projects an event of the app (broadcast.ts) is about. The events have no common form: most start with the id of
// a project or of a session, some with an object that holds one, others with a list or a path. This is the only place
// that takes the id out of them, and what it does not recognise counts for every project: read once too often, never old.
import { fieldsOf } from '../../common/unknown-values';

export interface EventScopeDeps {
  isProject: (id: string) => boolean;
  /** The project of a session: null when it is in none, undefined when no session has that id. */
  ownerOf: (sessionId: string) => string | null | undefined;
}

const textOr = (value: unknown, other: string | null): string | null => (typeof value === 'string' && value ? value : other);

/** The id an event starts with, a project's before a session's; null when it holds none. */
function idIn([first]: readonly unknown[]): string | null {
  const { projectId, sessionId } = fieldsOf(first);
  return textOr(first, textOr(projectId, textOr(sessionId, null)));
}

/** The ids of the projects an event touches, none for a session outside every project; null for all of them. */
export function projectsTouched(args: readonly unknown[], { isProject, ownerOf }: EventScopeDeps): string[] | null {
  const id = idIn(args);
  if (id === null) return null;
  if (isProject(id)) return [id];
  const owner = ownerOf(id);
  if (owner === undefined) return null;
  return owner === null ? [] : [owner];
}
