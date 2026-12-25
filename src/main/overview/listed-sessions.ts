// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The sessions of a project as the app's lists have them (session-cache.ts, projects.ts), with no more of each than the
// widgets of the Overview say: the ones on disk, without those of a hidden folder or of a CLI that is turned off, and the
// ones that have only a terminal so far.
import { starterIdOf } from '../../../shared/src/session-origin';
import { createOwnership } from '../activity/ownership';
import type { DbModule } from '../main-types';
import { sessionTitle } from '../session-title';
import type { OpenTerminal, ProjectSessions } from './project-sessions';

export interface ListedRow {
  id: string;
  /** On one line, '' when it has none. */
  title: string;
  /** Its last activity. */
  at: number | null;
  trackId: string | null;
  /** The session that started it, or the app outside Axiboard. */
  launchedBy: string | null;
  squadName: string | null;
  isArchived: boolean;
  /** It has no conversation on disk yet: its time is that of its terminal. */
  isOnlyTerminal?: true;
}

export interface ListedSessionsDeps {
  db: Pick<DbModule, 'listProjects' | 'getMeta' | 'getAllMeta' | 'getAllCached' | 'getSetting'>;
  sessions: Pick<ProjectSessions, 'openIn' | 'titleOf'>;
}

export type ListedSessions = (projectId: string) => ListedRow[];

const timeOf = (date: string | number | null | undefined): number | null => {
  const at = date === null || date === undefined ? NaN : new Date(date).getTime();
  return Number.isFinite(at) ? at : null;
};

/** What the lists leave out. */
function leftOut(db: ListedSessionsDeps['db']): (row: { projectPath?: string | null; runtime?: string | null }) => boolean {
  const { hiddenProjects, disabledHarnesses } = db.getSetting('global') ?? {};
  const hidden = new Set<unknown>(Array.isArray(hiddenProjects) ? hiddenProjects : []);
  const disabled = new Set<unknown>(disabledHarnesses ?? []);
  return ({ projectPath, runtime }) => !projectPath || hidden.has(projectPath) || disabled.has(runtime || 'claude');
}

/** What the user and the app keep of a session, beside what is on disk. */
const keptOf = (meta: ReturnType<ListedSessionsDeps['db']['getMeta']> | undefined): Omit<ListedRow, 'id' | 'title' | 'at' | 'isOnlyTerminal'> =>
  ({ trackId: meta?.trackId ?? null, launchedBy: starterIdOf(meta?.launchedBy), squadName: meta?.squadName ?? null, isArchived: !!meta?.archived });

export function createListedSessions({ db, sessions }: ListedSessionsDeps): ListedSessions {
  function ofTerminal({ id, session }: OpenTerminal): ListedRow {
    const kept = keptOf(db.getMeta(id));
    return { id, title: sessions.titleOf(id) || (session.isPlainTerminal ? 'Terminal' : ''), at: timeOf(session._openedAt), ...kept, trackId: session.trackId ?? kept.trackId, isOnlyTerminal: true };
  }

  return (projectId) => {
    const metas = db.getAllMeta();
    const owner = createOwnership({ listProjects: () => db.listProjects(), getAllMeta: () => metas });
    const isLeftOut = leftOut(db);
    const listed = new Map<string, ListedRow>();
    for (const row of db.getAllCached()) {
      const { sessionId: id, projectPath, modified } = row;
      if (isLeftOut(row) || owner(id, projectPath) !== projectId) continue;
      const meta = metas.get(id);
      listed.set(id, { id, title: sessionTitle({ meta, row, live: null }), at: timeOf(modified), ...keptOf(meta) });
    }
    for (const one of sessions.openIn(projectId)) if (!one.session.exited && !listed.has(one.id)) listed.set(one.id, ofTerminal(one));
    return [...listed.values()];
  };
}
