// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// sources-sessions.ts — what the sources of the widgets on the sessions answer: the ones in the lists, the ones with a
// terminal, what those do and wait for, what they left to read, and what they changed. sources.ts puts them with the
// others.
//
// A session is told by the id it has now, and `title` is its name in one line, empty when it has none.
//
// Shared with the phone app (@axiboard/shared): no DOM, no Node.
import type { Confirmation, LiveState, Session } from '../remote/dto';
import type { PermissionCall } from '../permission-call';
import type { SessionPullRequest } from '../session-next-step';

/** A session with a terminal. */
type OpenSession = {
  session: Session;
  live: LiveState;
  title: string;
  /** It waits for the user: it is one of `waiting`, by the same rule, whatever its terminal does meanwhile. */
  asks: boolean;
  /** Since when it works; left out while it does not, or when the app was not there when it began. */
  workingSince?: number;
};

/** The sessions of the project that have a terminal, a plain one too. */
type SessionsSource = { sessions: OpenSession[] };

/**
 * What a session waits for: `permission` and `plan` when its CLI says that much, `attention` when it says only that it
 * waits, or asks something whose text is not known.
 */
type WaitingFor =
  /** A question of Axiboard's own, to answer with yes or no. One of an app outside Axiboard has its `client`, and no session. */
  | { kind: 'confirmation'; confirmation: Confirmation }
  /** A question of the agent's. `text` is null where it cannot be shown; `more` is how many come with it. */
  | { kind: 'question'; callId: string; text: string | null; more: number }
  /** A change to a file the agent wants reviewed; `file` is null when it did not say which. */
  | { kind: 'diff'; diffId: string; file: string | null }
  /** `call` is what for, where it is certain and can be shown: it is answered without the terminal then. */
  | { kind: 'permission'; call?: PermissionCall }
  | { kind: 'plan' | 'attention' };

/**
 * `session` is the title of the session, empty when it has none; `askedAt` is left out while it is not known. `projectId` is told
 * when those of all the projects are asked for (everywhere.ts), null for a session in none.
 */
type WaitingItem = { sessionId: string; session: string; askedAt?: number; projectId?: string | null } & WaitingFor;

/** What the sessions of the project wait for the user to answer. */
type WaitingSource = { items: WaitingItem[] };

/** A session of the lists, with the name of its track. */
type ListedItem = { sessionId: string; title: string; at: number | null; track: string | null };

/** A session of a squad: the ones another session started, and that one. */
type SquadMember = {
  sessionId: string;
  title: string;
  /** Its name in the squad, “lead” for the first. */
  name: string | null;
  /** How many sessions stand over it. */
  depth: number;
  at: number | null;
  /** Who started the first of a squad, when that is not in the project's list: a session of another project, or an app outside Axiboard. */
  startedBy?: string;
};

type TreeSource = {
  /** The sessions in the lists, and the archived ones that are left out of them. */
  total: number;
  archived: number;
  tracks: number;
  /** The last ones that did something, the latest first; not all of them when they are many. */
  recent: ListedItem[];
  /** Each after the one that started it, the squad with the latest work first; not all of them when they are many. */
  squads: SquadMember[];
  squadsTotal: number;
  membersTotal: number;
};

/** The pull requests the sessions of the lists are linked to, as the app last knew them. */
type SessionPullsSource = { bySession: Record<string, SessionPullRequest[]> };

/** A session set aside, and when it is back. */
type LaterItem = { sessionId: string; title: string; until: number; note: string };

type LaterSource = { sessions: LaterItem[] };

/** Something a session changed in Axiboard with its tools, in words. */
type ChangeItem = {
  id: number;
  sessionId: string;
  title: string;
  at: number;
  what: string;
  canUndo: boolean;
  isUndone: boolean;
};

/** The last ones, the latest first; `hasMore` when there are others before them. */
type ChangesSource = { changes: ChangeItem[]; hasMore: boolean };

/** A session that finished, and that the user has not opened since. */
type UnreadItem = {
  sessionId: string;
  title: string;
  /** Null when the app was not there when it did. */
  finishedAt: number | null;
  /** The first lines of its last message; null where they are not read, or cannot be shown. */
  said: string | null;
};

type MarksSource = { unread: UnreadItem[] };

/** A session that finished a turn, and when: by its mark or, for one that finished while the app was closed, by its last message. */
type FinishedItem = { sessionId: string; title: string; at: number };

type VisitsSource = {
  /** The end of the user's visit to the project before this one, on any device; null during the first. */
  sinceAt: number | null;
  /** The sessions that finished since then, the latest first, without those that work again or wait; not all of them when they are many. */
  finished: FinishedItem[];
};

/** What a session at work is doing: the command it waits for, or the last thing it did. */
type Doing = { kind: 'command'; text: string; since: number; ofSubagent: boolean } | { kind: 'action'; text: string; at: number };

/** `doing` is null when its actions are not known, or not kept; `cliTitle` is what its CLI says of itself. */
type WorkSign = { sessionId: string; doing: Doing | null; cliTitle: string | null };

type SignsSource = { signs: WorkSign[] };

export type { ChangeItem, ChangesSource, Doing, FinishedItem, LaterItem, LaterSource, ListedItem, MarksSource, OpenSession, SessionPullsSource, SessionsSource, SignsSource, SquadMember, TreeSource, UnreadItem, VisitsSource, WaitingItem, WaitingSource, WorkSign };
