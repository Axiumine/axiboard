// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the app keeps of the sessions of the project, running or not: the list of them with their squads, the pull
// requests they are linked to, the ones set aside until later, and what they changed in Axiboard. An archived one is in
// none of these but the last.
import type { ChangesSource, LaterSource, SessionPullsSource, TreeSource } from '../../../../shared/src/overview/sources-sessions';
import type { SessionPullRequest } from '../../../../shared/src/session-next-step';
import type { SetAside } from '../../../common/ipc/session-later-api';
import { clientName } from '../../external/client-id';
import type { Change } from '../../manage/change-log';
import { changeRow, type Names } from '../../manage/change-view';
import { VOICE_ID, VOICE_NAME } from '../../voice/voice-id';
import type { ListedRow, ListedSessions } from '../listed-sessions';
import type { ProjectSessions } from '../project-sessions';
import type { SourceReader } from '../reading';
import { squadsIn } from '../squads';

/** More than the tallest card has room for; the rest is only counted. */
const MOST_ROWS = 60;

/** The lists changed: a session is new, has another name, did something, or went. */
const LIST_EVENTS = ['projects-changed', 'session-detected', 'session-forked', 'global-settings-changed'];

export interface TreeDeps {
  listed: ListedSessions;
  tracksOf: (projectId: string) => { id: string; name: string }[];
  /** The name of a session, whatever its project; '' when it has none, or there is no such session. */
  titleOf: ProjectSessions['titleOf'];
}

const byLatest = (a: ListedRow, b: ListedRow): number => (b.at ?? 0) - (a.at ?? 0);

export function treeReader({ listed, tracksOf, titleOf }: TreeDeps): SourceReader<TreeSource, 'now'> {
  /** For the first of a squad, whoever started it from outside the list. */
  function startedBy({ launchedBy }: ListedRow): { startedBy?: string } {
    const name = launchedBy ? (clientName(launchedBy) ?? titleOf(launchedBy)) : '';
    return name ? { startedBy: name } : {};
  }

  return {
    kind: 'now',
    events: [...LIST_EVENTS, 'process-exited'],
    read({ id: projectId }) {
      const all = listed(projectId);
      const rows = all.filter(({ isArchived }) => !isArchived);
      const tracks = new Map(tracksOf(projectId).map(({ id, name }) => [id, name]));
      const squads = squadsIn(rows);
      return Promise.resolve({
        value: {
          total: rows.length,
          archived: all.length - rows.length,
          tracks: tracks.size,
          recent: [...rows]
            .sort(byLatest)
            .slice(0, MOST_ROWS)
            .map(({ id, title, at, trackId }) => ({ sessionId: id, title, at, track: tracks.get(trackId ?? '') ?? null })),
          squads: squads.members.slice(0, MOST_ROWS).map(({ row, depth }) => ({
            sessionId: row.id,
            title: row.title,
            name: row.squadName,
            at: row.at,
            depth,
            ...(depth === 0 && startedBy(row)),
          })),
          squadsTotal: squads.count,
          membersTotal: squads.members.length,
        },
      });
    },
  };
}

type OfProject = Pick<ProjectSessions, 'among' | 'titleOf'> & { isArchived: (sessionId: string) => boolean };

/** What is kept by session, of those of the project that are in its lists. */
function ofProject<T>({ among, isArchived }: OfProject, projectId: string, bySession: Readonly<Record<string, T>>): [string, T][] {
  const own = among(projectId, Object.keys(bySession));
  return Object.entries(bySession).filter(([id]) => own.has(id) && !isArchived(id));
}

export function sessionPullsReader(sessions: OfProject, isOn: () => boolean): SourceReader<SessionPullsSource, 'now'> {
  return {
    kind: 'now',
    events: [...LIST_EVENTS, 'session-pull-requests-changed'],
    async read({ id: projectId }, { ask }) {
      if (!isOn()) return { off: 'The pull requests of the sessions are turned off in Settings › Features.' };
      const { bySession } = await ask<{ bySession: Record<string, SessionPullRequest[]> }>('get-session-pull-requests');
      return { value: { bySession: Object.fromEntries(ofProject(sessions, projectId, bySession)) } };
    },
  };
}

export function laterReader(sessions: OfProject): SourceReader<LaterSource, 'now'> {
  return {
    kind: 'now',
    events: [...LIST_EVENTS, 'sessions-later-changed'],
    async read({ id: projectId }, { ask }) {
      const { isOn, bySession } = await ask<{ isOn: boolean; bySession: Record<string, SetAside> }>('get-sessions-later');
      if (!isOn) return { off: 'Setting a session aside is turned off in Settings › Features.' };
      const aside = ofProject(sessions, projectId, bySession).map(([sessionId, { until, note }]) => ({ sessionId, title: sessions.titleOf(sessionId), until: Date.parse(until), note }));
      return { value: { sessions: aside.toSorted((a, b) => a.until - b.until) } };
    },
  };
}

export interface ChangesDeps {
  /** The last changes made to the project or by its sessions, the newest first. */
  changesAbout: (projectId: string, limit: number) => Change[];
  names: Names;
  titleOf: ProjectSessions['titleOf'];
}

export function changesReader({ changesAbout, names, titleOf }: ChangesDeps): SourceReader<ChangesSource, 'now'> {
  return {
    kind: 'now',
    events: [...LIST_EVENTS, 'session-changes-changed'],
    read({ id: projectId }) {
      const found = changesAbout(projectId, MOST_ROWS + 1);
      const changes = found.slice(0, MOST_ROWS).map((change) => {
        const { id, at, what, canUndo, undoneAt } = changeRow(names, change);
        return { id, at, what, canUndo, isUndone: undoneAt !== null, sessionId: change.sessionId, title: change.sessionId === VOICE_ID ? VOICE_NAME : titleOf(change.sessionId) };
      });
      return Promise.resolve({ value: { changes, hasMore: found.length > MOST_ROWS } });
    },
  };
}
