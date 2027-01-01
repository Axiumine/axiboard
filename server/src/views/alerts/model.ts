// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// "Needs you": what waits for the user in every project (shared/src/overview/everywhere.ts), as the desktop lists it:
// its buttons, all of what it asks, where it leads and its rows of the side bar.
import type { EveryNeed } from '@axiboard/shared/overview/everywhere';
import { needSub, permissionOf } from '@axiboard/shared/overview/need-words';
import type { Row, RowButton } from '@axiboard/shared/overview/types';
import type { ViewTarget } from '../../ui/contract';
import type { SidebarRow } from '../../ui/sidebar-model';

/** The needs the side bar lists by name; the rest are counted. */
export const LISTED = 4;

export const needKey = (need: EveryNeed): string => `${need.projectId ?? ''}:${need.from}:${need.row.key}`;

export interface Answers {
  readonly yes: RowButton | undefined;
  readonly no: RowButton | undefined;
  /** The buttons that are neither, and that do more than Enter does. */
  readonly others: readonly RowButton[];
}

type Verdict = Extract<RowButton['action'], { op: 'answer-permission' | 'answer-confirmation' }>;

const isVerdict = (action: RowButton['action']): action is Verdict => action.op === 'answer-permission' || action.op === 'answer-confirmation';

export function answersOf({ buttons = [], open }: Pick<Row, 'buttons' | 'open'>): Answers {
  const verdict = (yes: boolean): RowButton | undefined => buttons.find(({ action }) => isVerdict(action) && action.yes === yes);
  return { yes: verdict(true), no: verdict(false), others: buttons.filter(({ action }) => !isVerdict(action) && action !== open) };
}

/** All of what is asked: the command of a permission, what a question of Axiboard's is about, else the row's words. */
export function bodyOf(row: Row): string {
  const call = permissionOf(row);
  if (call) return call.text;
  // The words asked before its yes: "Allow this?", then all of it.
  const asked = answersOf(row).yes?.confirm;
  if (asked) return asked.slice(asked.indexOf('\n') + 1).trim();
  return [row.detail, row.state].filter(Boolean).join(' · ');
}

/** The call of a question of an agent, which can be taken off the list; null for another need. */
export function questionOf({ key }: Row): string | null {
  const [kind, , ...call] = key.split(':');
  return kind === 'question' ? call.join(':') : null;
}

export interface Place {
  readonly view: string;
  readonly target: ViewTarget;
}

/** Where Enter leads: Axiboard's question in full, the change to review, or the session; null to do what the row does. */
export function placeOf({ key, open }: Row): Place | null {
  const [kind, first = '', ...rest] = key.split(':');
  if (kind === 'confirmation') return { view: 'alerts.questions', target: { focusOn: { id: first } } };
  if (kind === 'diff') return { view: 'alerts.changes', target: { focusOn: { diffId: rest.join(':') } } };
  return open?.op === 'open-session' ? { view: 'terminal.live', target: { sessionId: open.id } } : null;
}

function headRow(count: number): SidebarRow {
  const waits = count > 0;
  return { key: 'needs', title: waits ? 'Needs you' : 'Nothing needs you', detail: waits ? String(count) : undefined, mark: waits ? '!' : '✓', tone: waits ? 'warning' : 'muted', indent: 0, target: {}, viewId: 'alerts.needs' };
}

/**
 * Two lines, so that both are read: who waits, and under it what it asks, which the cursor passes over. What is asked
 * comes first, and the project after it only where there is room.
 */
function needRows(need: EveryNeed): SidebarRow[] {
  const key = needKey(need);
  const asks = needSub({ project: '', row: need.row });
  const title = asks || need.project;
  const leads = { target: { focusOn: { need: key } }, viewId: 'alerts.needs', search: `${need.row.text} ${needSub(need)}` };
  const row: SidebarRow = { key: `need:${key}`, title: need.row.text, mark: '!', tone: 'warning', indent: 2, ...leads };
  const more = asks ? need.project : '';
  return title ? [row, { key: `need-asks:${key}`, title, more, tone: 'muted', indent: 4, heading: true, below: true, ...leads }] : [row];
}

/** "Needs you" on top of the side bar: how many, and the first of them. */
export function blockRows(needs: readonly EveryNeed[]): SidebarRow[] {
  const more = needs.length - LISTED;
  const rest: SidebarRow[] = more > 0 ? [{ key: 'needs-more', title: `+${more} more`, indent: 2, tone: 'muted', target: {}, viewId: 'alerts.needs' }] : [];
  return [headRow(needs.length), ...needs.slice(0, LISTED).flatMap(needRows), ...rest];
}
