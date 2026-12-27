// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the sessions of the project left to read, and what those at work are doing. The words of an agent are read when
// somebody asks for them, for the few sessions a card has room for, and are kept nowhere but in the last answer; what a
// session does comes from the index of the actions, which a project can turn off.
import type Database from 'better-sqlite3';
import { shortTarget, toolLabel } from '../../../../shared/src/activity-text';
import type { ActivitySettings } from '../../../../shared/src/activity-types';
import { placeOfFile } from '../../../../shared/src/overview/paths';
import type { Doing, MarksSource, SignsSource, UnreadItem, WorkSign } from '../../../../shared/src/overview/sources-sessions';
import { redact } from '../../activity/redact';
import type { ListedSession } from '../../activity/sources';
import type { OpenCommand, WorkSigns } from '../../work-signs';
import { firstLines } from '../first-lines';
import type { OpenTerminal, ProjectSessions } from '../project-sessions';
import type { OverviewProject, ReadTools, SourceReader } from '../reading';
import { MARKS_CHANGED, type SessionMarks } from '../visits';
import { questioners } from './sessions';

/** The sessions whose words are read: a card shows no more of them. */
const MOST_READ = 5;
/** A CLI may write its answer a moment after it says that it finished: words read sooner are read again. */
const WRITTEN_AFTER_MS = 10_000;
/** The signs are read this often at most: the index and the transcripts change with every step of a session. */
const SIGNS_EVERY_MS = 15_000;
const MOST_CHARS = 80;

export interface MarksDeps {
  /** The sessions marked as unread in the window. */
  unread: () => readonly string[];
  marks: Pick<SessionMarks, 'of'>;
  sessions: Pick<ProjectSessions, 'among' | 'idNow' | 'titleOf'> & { isArchived: (sessionId: string) => boolean };
  /** Whether the agents' words may be shown somewhere, on this computer or on a phone: each answer leaves without them where they may not (agent-words.ts). */
  mayQuote: () => boolean;
}

type Last = ReadTools<MarksSource>['last'];

/** What was read of it before, while it is still its last message; undefined when it is to be read. */
function keptWords({ sessionId, finishedAt }: UnreadItem, last: Last): string | undefined {
  const before = last?.value.unread.find((one) => one.sessionId === sessionId);
  if (!last || !before?.said || finishedAt === null || before.finishedAt !== finishedAt) return undefined;
  return last.readAt - finishedAt > WRITTEN_AFTER_MS ? before.said : undefined;
}

async function wordsOf(item: UnreadItem, { ask, last }: ReadTools<MarksSource>): Promise<string | null> {
  const kept = keptWords(item, last);
  if (kept !== undefined) return kept;
  try {
    const { text } = await ask<{ text: string }>('get-session-last-message', item.sessionId);
    return firstLines(text) || null;
  } catch {
    // Its transcript is gone, or cannot be read: that it finished is still true.
    return null;
  }
}

export function marksReader({ unread, marks, sessions, mayQuote }: MarksDeps): SourceReader<MarksSource, 'now'> {
  return {
    kind: 'now',
    events: ['session-notices-changed', 'open-questions-changed', MARKS_CHANGED, 'projects-changed', 'session-detected', 'session-forked', 'global-settings-changed'],
    async read({ id: projectId }, tools) {
      // One that asks something did not finish: it is told where it waits.
      const asked = await questioners(tools.ask, sessions);
      const ids = [...sessions.among(projectId, unread())].filter((id) => !asked.has(id) && !sessions.isArchived(id));
      const known = marks.of(new Set(ids));
      const items = ids
        .map((sessionId): UnreadItem => {
          const finishedAt = known.get(sessionId)?.finishedAt;
          return { sessionId, title: sessions.titleOf(sessionId), finishedAt: finishedAt ? Date.parse(finishedAt) : null, said: null };
        })
        .sort((a, b) => (b.finishedAt ?? 0) - (a.finishedAt ?? 0));
      if (!mayQuote()) return { value: { unread: items } };
      const read = await Promise.all(items.slice(0, MOST_READ).map(async (item) => ({ ...item, said: await wordsOf(item, tools) })));
      return { value: { unread: [...read, ...items.slice(MOST_READ)] } };
    },
  };
}

interface ActionRow {
  tool: string;
  target: string;
  gist: string | null;
  at: string;
}

export type LastActionOf = (sessionId: string, since: number) => ActionRow | null;

/** The last action of a session since a time. `database` has the activity's tables by the time it is asked. */
export function createLastAction(database: Database.Database): LastActionOf {
  let stmt: Database.Statement<[string, string], ActionRow> | undefined;
  return (sessionId, since) => {
    stmt ??= database.prepare('SELECT tool, target, gist, at FROM activity_actions WHERE sessionId = ? AND at >= ? ORDER BY at DESC, id DESC LIMIT 1');
    return stmt.get(sessionId, new Date(since).toISOString()) ?? null;
  };
}

export interface SignsDeps {
  sessions: Pick<ProjectSessions, 'openIn'>;
  /** What the index knows of a session; none while its transcript is not in it. */
  row: (sessionId: string) => ListedSession | null;
  signsOf: (row: ListedSession, since: number) => WorkSigns;
  lastActionOf: LastActionOf;
}

const cut = (text: string): string => (text.length > MOST_CHARS ? `${text.slice(0, MOST_CHARS - 1)}…` : text);

/** `Edit · src/a.ts`: a file by its place in the project, a command by its first words. */
function actionText({ tool, target, gist }: ActionRow, { root, folders }: OverviewProject): string {
  const file = gist ? null : placeOfFile([root, ...folders], target);
  const what = redact(gist || file?.path || shortTarget(target))
    .replace(/\s+/g, ' ')
    .trim();
  return cut(what ? `${toolLabel(tool)} · ${what}` : toolLabel(tool));
}

const ofCommand = ({ command, since, ofSubagent }: OpenCommand): Doing => ({ kind: 'command', text: redact(command), since, ofSubagent });

export function signsReader({ sessions, row, signsOf, lastActionOf }: SignsDeps): SourceReader<SignsSource, 'heavy'> {
  function doingOf({ id, session }: OpenTerminal, project: OverviewProject): Doing | null {
    const known = row(id);
    const since = session._workingSince ?? session._openedAt;
    if (!known || !since) return null;
    const { command } = signsOf(known, since);
    if (command) return ofCommand(command);
    const action = lastActionOf(id, since);
    return action && { kind: 'action', text: actionText(action, project), at: Date.parse(action.at) };
  }

  return {
    kind: 'heavy',
    maxAge: SIGNS_EVERY_MS,
    rest: SIGNS_EVERY_MS,
    events: ['cli-busy-state', 'cli-subagent-state', 'activity-changed', 'session-quiet', 'process-exited', 'session-detected', 'session-forked', 'global-settings-changed'],
    async read(project, { ask }) {
      const { index } = await ask<ActivitySettings>('get-activity-settings', project.id);
      const atWork = sessions.openIn(project.id).filter(({ session: { exited, _cliBusy, _subagentsBusy } }) => !exited && (_cliBusy || _subagentsBusy));
      const signs: WorkSign[] = atWork.map((one) => ({ sessionId: one.id, doing: index ? doingOf(one, project) : null, cliTitle: one.session._cliTitle?.trim() || null }));
      return { value: { signs } };
    },
  };
}
