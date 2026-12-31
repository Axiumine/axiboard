// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// sessions.ts — what the sessions of the project wait for the user to answer. The other widgets of the Sessions tab are in
// live-sessions.ts and session-lists.ts.
//
// Shared with the phone app (@axiboard/shared): no DOM, no Node.
import type { PermissionCall } from '../../permission-call';
import type { Confirmation } from '../../remote/dto';
import { CATALOG } from '../catalog';
import { baseName } from '../paths';
import type { WaitingItem, WaitingSource } from '../sources-sessions';
import type { Action, IconName, Row, RowButton, WidgetView } from '../types';
import { fromSources } from '../view-state';
import { agoText } from '../when';
import { askersOf, byAge, isOfApp } from '../what-waits';
import type { WidgetDef } from '../widget';
import { countOf, nameOf } from './session-words';

/** What a session wants, in words, and the button that answers it. */
interface Asked {
  id: string;
  icon: IconName;
  detail: string;
  button: string;
}

function questionText(text: string | null, more: number): string {
  const question = text?.replace(/\s+/g, ' ').trim() || 'asks you something';
  return more > 0 ? `${question} (+${more} more)` : question;
}

function askedBy(item: Exclude<WaitingItem, { kind: 'confirmation' }>): Asked {
  switch (item.kind) {
    case 'question':
      return { id: item.callId, icon: 'question', detail: questionText(item.text, item.more), button: 'Answer' };
    case 'diff':
      return { id: item.diffId, icon: 'file', detail: item.file ? `wants you to review ${baseName(item.file)}` : 'wants you to review a change', button: 'Review' };
    case 'permission':
      return { id: '', icon: 'shield', detail: 'asks for a permission', button: 'Answer' };
    case 'plan':
      return { id: '', icon: 'phase', detail: 'wants you to approve its plan', button: 'Review' };
    case 'attention':
      return { id: '', icon: 'session', detail: 'waits for you', button: 'Open' };
  }
}

/** A question longer than this does not fit the dialog that asks before a yes: it is answered where all of it can be read. */
const ASK_CHARS = 600;

/** What is shown of each thing a long question is about, where there is no session to read it in. */
const PART_CHARS = 90;
const partOf = (text: string): string => (text.length > PART_CHARS ? `${text.slice(0, PART_CHARS)}…` : text);

const aboutText = ({ title, details }: Confirmation, wordsOf: (value: string) => string): string => [title, ...details.map(({ label, value }) => `${label}: ${wordsOf(value)}`)].join('\n');

/**
 * A question of Axiboard's own. Its yes asks again, with all that it is about, as a yes given without reading may do harm. One
 * of an app outside Axiboard has no session to be read in: when it is long, its yes says that this is not all of it, and where
 * the rest is.
 */
function confirmationButtons(confirmation: Confirmation, open: Action | null): RowButton[] {
  const { id } = confirmation;
  const all = aboutText(confirmation, (value) => value);
  const no: RowButton = { label: "Don't allow", action: { op: 'answer-confirmation', id, yes: false } };
  const yes = (asked: string): RowButton => ({ label: 'Allow', action: { op: 'answer-confirmation', id, yes: true }, confirm: `Allow this?\n\n${asked}` });
  if (all.length <= ASK_CHARS) return [no, yes(all)];
  if (open) return [no, { label: 'Read it', action: open }];
  return [no, yes(`${aboutText(confirmation, partOf)}\n\nThis is not all of it. The whole question is the one Axiboard shows by itself: read it there first.`)];
}

/** All that is asked is in the row, so its yes does not ask again. */
function permissionButtons(sessionId: string, { callId }: PermissionCall): RowButton[] {
  const answer = (yes: boolean): Action => ({ op: 'answer-permission', sessionId, callId, yes });
  return [
    { label: 'Deny', action: answer(false) },
    { label: 'Allow', action: answer(true) },
  ];
}

function waitingRow(item: WaitingItem, now: number): Row {
  const open: Action = { op: 'open-session', id: item.sessionId };
  const when = agoText(item.askedAt, now);
  const common = { tone: 'warn' as const, text: nameOf(item.session), ...(when && { meta: when }) };
  if (item.kind === 'confirmation') {
    const { confirmation } = item;
    const asked = { ...common, key: `confirmation:${confirmation.id}`, icon: 'shield' as const, detail: confirmation.title };
    // An app outside Axiboard has no session to open.
    if (confirmation.client) return { ...asked, text: confirmation.client, buttons: confirmationButtons(confirmation, null) };
    return { ...asked, open, buttons: confirmationButtons(confirmation, open) };
  }
  if (item.kind === 'permission' && item.call) {
    const { call } = item;
    return { ...common, open, key: `permission:${item.sessionId}:${call.callId}`, icon: 'shield', detail: `${call.tool}: ${call.text}`, lines: 6, buttons: permissionButtons(item.sessionId, call) };
  }
  const { id, icon, detail, button } = askedBy(item);
  return { ...common, open, key: `${item.kind}:${item.sessionId}:${id}`, icon, detail, buttons: [{ label: button, action: open }] };
}

function waitingView({ items }: WaitingSource, now: number): WidgetView {
  if (!items.length) return { state: 'empty', text: 'No open questions' };
  const asking = askersOf(items);
  const apps = asking.filter(isOfApp).length;
  const sessions = asking.length - apps;
  return {
    state: 'ready',
    body: { kind: 'rows', rows: [...items].sort(byAge).map((item) => waitingRow(item, now)) },
    count: [sessions ? countOf(sessions, 'session') : '', apps ? countOf(apps, 'app') : ''].filter(Boolean).join(' · '),
    total: items.length,
  };
}

const waiting: WidgetDef = {
  ...CATALOG.waiting,
  sources: ['waiting'],
  shape: 'rows',
  view: (input) => fromSources(input, ['waiting'], (sources) => waitingView(sources.waiting, input.now)),
};

export { waiting, waitingRow };
