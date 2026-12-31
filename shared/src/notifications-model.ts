// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The notification centre's rules, for the desktop (its main process and its
// windows) and the phone: the three boxes, what can be done with one
// notification of a box and with all of them, and the words for it. The main
// process keeps the notifications (src/main/notification-store.ts) and checks
// every move here again. No DOM, no Node.

/**
 * Why there is a notification: the session needs you ('attention') or finished
 * its turn ('finished'), which Axiboard sees by itself; its agent sent one
 * ('agent', notify_user) or a message to you ('message', send_message to "owner");
 * or a text and files another of your devices sent to this one ('sent', send-model.ts).
 */
type NotificationKind = 'attention' | 'finished' | 'agent' | 'message' | 'sent';

type NotificationBox = 'unread' | 'read' | 'archived';

/** A file that came with a 'sent' one. It waits on the computer until it is `gone`. */
type SentFile = { id: string; name: string; size: number; gone?: boolean };

type UserNotification = {
  id: number;
  /** '' for a 'sent' one, which is about no session. */
  sessionId: string;
  kind: NotificationKind;
  /** Its first line: the session's name, or what the agent wrote. */
  title: string;
  body: string;
  /** The session's name when it was last raised. */
  session: string;
  /** The name of the session's project; null in none. */
  project: string | null;
  /** A change that waited for a review. */
  diffId?: string;
  /** The project whose agent setup changed, on the warning about it. */
  setup?: string;
  /** The agent profile and the tab of its page it is about, as `<id>/<tab>`. */
  agent?: string;
  /** What came with a 'sent' one. */
  files?: SentFile[];
  /** How many times it was raised while unread. */
  count: number;
  box: NotificationBox;
  createdAt: number;
  /** When it was last raised: the lists are in this order, newest first. */
  lastAt: number;
};

type NotificationCounts = Record<NotificationBox, number>;

/** What was sent to one device is in its boxes alone: how many, by the device's id (send-model.ts). */
type OwnCounts = Record<string, NotificationCounts>;

/** One page of a box, newest first; `more` when older ones are left. */
type NotificationPage = { items: UserNotification[]; counts: NotificationCounts; more: boolean };

/** The answer to a change: how many are in each box now, or why it was refused. */
type NotificationChange = { counts: NotificationCounts } | { error: string };

type NotificationAction = { to: NotificationBox | 'deleted'; label: string };

const BOXES: readonly { key: NotificationBox; label: string; empty: string }[] = [
  { key: 'unread', label: 'Unread', empty: 'Nothing to read.' },
  { key: 'read', label: 'Read', empty: 'No notification you have read.' },
  { key: 'archived', label: 'Archived', empty: 'Nothing in the archive.' },
];

const READ = { to: 'read', label: 'Mark as read' } as const;
const DELETE_ALL = { to: 'deleted', label: 'Delete all' } as const;
const READ_ALL = { to: 'read', label: 'Mark all as read' } as const;
const ARCHIVE_ALL = { to: 'archived', label: 'Archive all' } as const;

const ACTIONS: Readonly<Record<NotificationBox, { one: readonly NotificationAction[]; all: readonly NotificationAction[] }>> = {
  unread: { one: [READ], all: [READ_ALL, ARCHIVE_ALL, DELETE_ALL] },
  read: {
    one: [
      { to: 'unread', label: 'Mark as unread' },
      { to: 'archived', label: 'Archive' },
    ],
    all: [{ to: 'unread', label: 'Mark all as unread' }, ARCHIVE_ALL, DELETE_ALL],
  },
  archived: { one: [READ, { to: 'deleted', label: 'Delete' }], all: [READ_ALL, DELETE_ALL] },
};

const KIND_LABELS: Readonly<Record<NotificationKind, string>> = { attention: 'Needs you', finished: 'Finished', agent: 'From the agent', message: 'Message', sent: 'Sent to you' };

/** A number this large is written as it and a plus. */
const MOST = 99;

/** How many one device has in each box: those every device shows, and its own. */
function countsFor(shared: NotificationCounts, own: OwnCounts | undefined, device: string | undefined): NotificationCounts {
  const mine = device === undefined ? undefined : own?.[device];
  return mine ? { unread: shared.unread + mine.unread, read: shared.read + mine.read, archived: shared.archived + mine.archived } : shared;
}

/** What can be done in a box: with `one` of its notifications, and with `all` of them. */
function actionsFor(box: NotificationBox): { one: readonly NotificationAction[]; all: readonly NotificationAction[] } {
  return ACTIONS[box];
}

function isBox(value: unknown): value is NotificationBox {
  return value === 'unread' || value === 'read' || value === 'archived';
}

/** Whether one notification may go from a box to another: where the box has a button for it. */
function mayMove(from: NotificationBox, to: NotificationBox): boolean {
  return ACTIONS[from].one.some((action) => action.to === to);
}

/**
 * Whether Axiboard raises this kind by itself. These share one unread line for
 * each session, which counts, and opening the session reads them; the others
 * are a line each, read only when the user says so.
 */
function isAutomatic(kind: NotificationKind): boolean {
  return kind === 'attention' || kind === 'finished';
}

const atMost = (count: number): string => (count > MOST ? `${MOST}+` : String(count));

/** The number in a notification's icon: how many times it was raised; empty for once. */
function countText(count: number): string {
  return count > 1 ? atMost(count) : '';
}

/** The number in the icon that opens the centre: the unread ones; empty for none. */
function unreadText(unread: number): string {
  return unread > 0 ? atMost(unread) : '';
}

/** Where it comes from: the session, unless the title says it already, and its project. */
function aboutText({ title, session, project }: Pick<UserNotification, 'title' | 'session' | 'project'>): string {
  return [session === title ? '' : session, project].filter(Boolean).join(' · ');
}

/** What is asked before a whole box is deleted. */
function deleteAllQuestion(box: NotificationBox, count: number): string {
  const which = count === 1 ? `the ${box} notification` : `the ${count} ${box} notifications`;
  return `Delete ${which}? It cannot be undone.`;
}

function kindLabel(kind: NotificationKind): string {
  return KIND_LABELS[kind];
}

export type { NotificationKind, NotificationBox, SentFile, UserNotification, NotificationCounts, OwnCounts, NotificationPage, NotificationChange, NotificationAction };

export { BOXES, countsFor, actionsFor, isBox, mayMove, isAutomatic, countText, unreadText, aboutText, deleteAllQuestion, kindLabel };
