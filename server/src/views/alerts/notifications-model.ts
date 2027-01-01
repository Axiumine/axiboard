// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The notification centre as rows and keys. Its rules are the shared ones (@axiboard/shared/notifications-model).
import { isClientId } from '@axiboard/shared/client-id';
import { aboutText, countText, kindLabel, type NotificationAction, type UserNotification } from '@axiboard/shared/notifications-model';
import { filesText } from '@axiboard/shared/send-model';
import { relativeTime } from '@axiboard/shared/session-rows';
import type { ViewTarget } from '../../ui/contract';
import type { ListRow } from '../../ui/kit';

/** The key of each move, for one notification; with shift, for the whole box. */
const KEYS: Readonly<Record<NotificationAction['to'], string>> = { read: 'm', unread: 'u', archived: 'a', deleted: 'x' };

export const keyOfAction = (action: NotificationAction, all: boolean): string => (all ? `shift+${KEYS[action.to]}` : KEYS[action.to]);

const MARKS: Readonly<Partial<Record<UserNotification['kind'], string>>> = { attention: '!', finished: '✓' };

/** The mark of its kind, and the colour: what needs the user stands out, then what is unread. */
function lookOf({ kind, box }: UserNotification): { mark: string; tone: 'warning' | 'accent' | 'muted' } {
  const mark = MARKS[kind] ?? '•';
  if (kind === 'attention') return { mark, tone: 'warning' };
  return { mark, tone: box === 'unread' ? 'accent' : 'muted' };
}

/** What is said with no session, as the report of the night or the quota reserve, is the program's: the engine names "A session" there. */
const fromWhere = (item: UserNotification): UserNotification => (item.kind === 'agent' && !item.sessionId ? { ...item, session: 'Axiboard Server' } : item);

export function notificationRow(item: UserNotification, now = Date.now()): ListRow {
  const count = countText(item.count);
  const about = [aboutText(fromWhere(item)) || filesText(item.files ?? []), relativeTime(new Date(item.lastAt).toISOString(), now), count && `×${count}`].filter(Boolean).join(' · ');
  return { title: item.title, detail: about, ...lookOf(item) };
}

/** What the selected one says, under the list. */
export function notificationText(item: UserNotification): string {
  const files = (item.files ?? []).map((file) => `${file.name}${file.gone ? ' (gone)' : ''}`);
  return [kindLabel(item.kind), item.body, files.length ? `Files: ${files.join(', ')}` : ''].filter(Boolean).join('\n');
}

interface Place {
  readonly view: string;
  readonly target: ViewTarget;
}

/** `<id>/<tab>` of an agent's page; the report of the night is no agent's: "While you are away". */
function agentPlace(agent: string): Place {
  const id = agent.split('/', 1).join('');
  return id === 'unattended' ? { view: 'away.main', target: {} } : { view: 'agents.page', target: { focusOn: { id, tab: agent.slice(id.length + 1) } } };
}

/** A session that runs opens as its terminal; a stopped one shows its last messages, as on the desktop. */
function sessionPlace(sessionId: string, running: boolean): Place | null {
  // An app outside Axiboard has no session here: what it asks is among the questions.
  if (isClientId(sessionId)) return { view: 'alerts.questions', target: {} };
  if (!sessionId) return null;
  return { view: running ? 'terminal.live' : 'sessions.chat', target: { sessionId } };
}

/** Where Enter goes, in the desktop's order; null for one that is about no place, whose words are said. */
export function notificationPlace({ sessionId, diffId, setup, agent }: UserNotification, running: boolean): Place | null {
  if (diffId) return { view: 'alerts.changes', target: { focusOn: { diffId } } };
  if (agent) return agentPlace(agent);
  return setup ? { view: 'agent-setup.review', target: { projectId: setup } } : sessionPlace(sessionId, running);
}
