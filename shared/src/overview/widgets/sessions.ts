// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// sessions.ts — the widgets of the Sessions tab.
//
// Shared with the phone app (@axiboard/shared): no DOM, no Node.
import type { Confirmation } from '../../remote/dto';
import { CATALOG } from '../catalog';
import type { WaitingItem, WaitingSource } from '../sources';
import type { Action, IconName, Row, RowButton, WidgetView } from '../types';
import { fromSources } from '../view-state';
import { agoText } from '../when';
import type { WidgetDef } from '../widget';

/** What a session wants, in words, and the button that answers it. */
interface Asked { id: string; icon: IconName; detail: string; button: string }

/** The last part of a path, of this computer or of Windows. */
const nameOf = (path: string): string => path.split(/[\\/]/).filter(Boolean).at(-1) ?? path;

function questionText(text: string | null, more: number): string {
  const question = text?.replace(/\s+/g, ' ').trim() || 'asks you something';
  return more > 0 ? `${question} (+${more} more)` : question;
}

function askedBy(item: Exclude<WaitingItem, { kind: 'confirmation' }>): Asked {
  switch (item.kind) {
    case 'question': return { id: item.callId, icon: 'question', detail: questionText(item.text, item.more), button: 'Answer' };
    case 'diff': return { id: item.diffId, icon: 'file', detail: item.file ? `wants you to review ${nameOf(item.file)}` : 'wants you to review a change', button: 'Review' };
    case 'permission': return { id: '', icon: 'shield', detail: 'asks for a permission', button: 'Answer' };
    case 'plan': return { id: '', icon: 'phase', detail: 'wants you to approve its plan', button: 'Review' };
    case 'attention': return { id: '', icon: 'session', detail: 'waits for you', button: 'Open' };
  }
}

/** A question longer than this does not fit the dialog that asks before a yes: it is answered where all of it can be read. */
const ASK_CHARS = 600;

/** A question of Axiboard's own. Its yes asks again, with all that it is about, as a yes given without reading may do harm. */
function confirmationButtons({ id, title, details }: Confirmation, open: Action): RowButton[] {
  const all = [title, ...details.map(({ label, value }) => `${label}: ${value}`)].join('\n');
  const no: RowButton = { label: "Don't allow", action: { op: 'answer-confirmation', id, yes: false } };
  if (all.length > ASK_CHARS) return [no, { label: 'Read it', action: open }];
  return [no, { label: 'Allow', action: { op: 'answer-confirmation', id, yes: true }, confirm: `Allow this?\n\n${all}` }];
}

function waitingRow(item: WaitingItem, now: number): Row {
  const open: Action = { op: 'open-session', id: item.sessionId };
  const text = item.session || 'New session';
  const when = agoText(item.askedAt, now);
  const common = { tone: 'warn' as const, text, open, ...(when && { meta: when }) };
  if (item.kind === 'confirmation') {
    const { confirmation } = item;
    return { ...common, key: `confirmation:${confirmation.id}`, icon: 'shield', detail: confirmation.title, buttons: confirmationButtons(confirmation, open) };
  }
  const { id, icon, detail, button } = askedBy(item);
  return { ...common, key: `${item.kind}:${item.sessionId}:${id}`, icon, detail, buttons: [{ label: button, action: open }] };
}

/** The one that waits for longest comes first; one that does not say since when comes last. */
const byAge = (a: WaitingItem, b: WaitingItem): number => (a.askedAt ?? Infinity) - (b.askedAt ?? Infinity) || 0;

function waitingView({ items }: WaitingSource, now: number): WidgetView {
  if (!items.length) return { state: 'empty', text: 'No open questions' };
  const sessions = new Set(items.map(({ sessionId }) => sessionId)).size;
  return {
    state: 'ready',
    body: { kind: 'rows', rows: [...items].sort(byAge).map(item => waitingRow(item, now)) },
    count: `${sessions} ${sessions === 1 ? 'session' : 'sessions'}`,
    total: items.length,
  };
}

const waiting: WidgetDef = {
  ...CATALOG.waiting,
  sources: ['waiting'],
  shape: 'rows',
  view: input => fromSources(input, ['waiting'], sources => waitingView(sources.waiting, input.now)),
};

export { waiting };
