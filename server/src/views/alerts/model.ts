// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What waits for the user, as rows: the questions that want a yes or no, the sessions that need them, and the questions
// the agents asked and still wait on.
import type { Confirmation } from '@axiboard/shared/remote/dto';
import type { SessionAlert } from '@axiboard/shared/remote/dto-files';
import type { OpenQuestionDto } from '@axiboard/shared/remote/dto-session-extras';
import { relativeTime } from '@axiboard/shared/session-rows';
import type { ViewTarget } from '../../ui/contract';
import type { ListRow } from '../../ui/kit';

export interface Waiting {
  readonly confirmations: readonly Confirmation[];
  readonly alerts: readonly SessionAlert[];
  readonly questions: readonly OpenQuestionDto[];
}

export type Need = { readonly kind: 'confirmation'; readonly confirmation: Confirmation } | { readonly kind: 'alert'; readonly alert: SessionAlert } | { readonly kind: 'question'; readonly question: OpenQuestionDto };

export function needs({ confirmations, alerts, questions }: Waiting): Need[] {
  return [...confirmations.map((confirmation): Need => ({ kind: 'confirmation', confirmation })), ...alerts.map((alert): Need => ({ kind: 'alert', alert })), ...questions.map((question): Need => ({ kind: 'question', question }))];
}

export function needKey(need: Need): string {
  if (need.kind === 'confirmation') return `c:${need.confirmation.id}`;
  if (need.kind === 'alert') return `a:${need.alert.sessionId}:${need.alert.diffId ?? need.alert.setup ?? need.alert.kind}`;
  return `q:${need.question.sessionId}:${need.question.callId}`;
}

export function needRow(need: Need, now = Date.now()): ListRow {
  if (need.kind === 'confirmation') return { title: `${need.confirmation.from} asks: ${need.confirmation.title}`, detail: 'yes or no', mark: '?', tone: 'warning' };
  if (need.kind === 'alert') {
    const { title, body, kind } = need.alert;
    return { title, detail: body, mark: kind === 'attention' ? '!' : '✓', tone: kind === 'attention' ? 'warning' : 'ok' };
  }
  const { session, text, more, at } = need.question;
  const extra = more ? ` (+ ${more} more)` : '';
  return { title: `${session}: ${text}${extra}`, detail: relativeTime(new Date(at).toISOString(), now), mark: '…', tone: 'info' };
}

/** Where Enter on a need goes: the view, and what it is about. */
export function needPlace(need: Need): { view: string; target: ViewTarget } {
  if (need.kind === 'confirmation') return { view: 'alerts.questions', target: { focusOn: { id: need.confirmation.id } } };
  if (need.kind === 'question') return { view: 'terminal.live', target: { sessionId: need.question.sessionId } };
  const { sessionId, diffId, setup } = need.alert;
  if (diffId) return { view: 'alerts.changes', target: { focusOn: { diffId } } };
  if (setup) return { view: 'agent-setup.review', target: { projectId: setup } };
  return { view: 'terminal.live', target: { sessionId } };
}
