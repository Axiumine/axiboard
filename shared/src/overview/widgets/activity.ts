// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// activity.ts — the widgets of the Activity tab: what the agents did in the last 30 days, the signals of what could go better
// and the reviews of the harness. Those of the costs are in activity-costs.ts.
//
// Shared with the phone app (@axiboard/shared): no DOM, no Node.
import { REVIEW_QUESTION, shortTarget, signalText, toolLabel } from '../../activity-text';
import type { ActivityCommand, ActivityReview, ActivitySignal, SignalKind } from '../../activity-types';
import { ACTIVITY_OFF, TURN_ON } from '../activity-off';
import { CATALOG } from '../catalog';
import type { ActivitySource } from '../sources-activity';
import type { Bar, Figure, IconName, Row, WidgetView } from '../types';
import { fromSources, softSource } from '../view-state';
import { dateText } from '../when';
import type { WidgetDef, WidgetInput } from '../widget';
import { ACTIVITY, DAYS, emptyView, readingNote } from './activity-words';
import { countText, numberText } from './git-words';

const NOTHING_DONE = 'No activity yet';

const fromActivity = (input: WidgetInput, build: (source: ActivitySource) => WidgetView): WidgetView => fromSources(input, ['activity'], ({ activity: source }) => build(source));

/** What a project with the review of the harness off has nothing of. */
const REVIEW_OFF: WidgetView = { state: 'off', text: ACTIVITY_OFF.review, act: TURN_ON };

// --- Activity ---

function totalsView(source: ActivitySource): WidgetView {
  const { sessions, actions, errors, agents } = source.totals;
  if (!actions) return emptyView(source, NOTHING_DONE);
  const figure = (key: string, count: number, noun: string): Figure => ({ key, value: numberText(count), label: `${noun}${count === 1 ? '' : 's'}`, open: ACTIVITY });
  return {
    state: 'ready',
    body: {
      kind: 'figures',
      figures: [figure('sessions', sessions, 'session'), figure('actions', actions, 'action'), { ...figure('errors', errors, 'error'), ...(errors > 0 && { tone: 'bad' as const }) }, figure('agents', agents, 'subagent')],
    },
    // Its card is mostly too low for the note: the head says it too, as the numbers are not all there.
    count: `last ${DAYS}${source.progress ? ' · still reading' : ''}`,
    ...readingNote(source),
  };
}

const totals: WidgetDef = { ...CATALOG.totals, sources: ['activity'], shape: 'figures', view: (input) => fromActivity(input, totalsView) };

// --- Signals ---

const SIGNAL_ICONS: Readonly<Record<SignalKind, IconName>> = {
  'repeated-command': 'tool',
  'throwaway-script': 'tool',
  'large-output': 'note',
  retried: 'cross',
  'failing-tool': 'cross',
  'reread-file': 'file',
};

function signalRow(signal: ActivitySource['signals'] extends (infer S)[] | null ? S : never): Row {
  const { kind, subject: about } = signal;
  // The sentence counts them and names none of its actions.
  const { subject, detail } = signalText({ ...signal, actions: [] } satisfies ActivitySignal);
  return { key: `${kind}:${about}`, icon: SIGNAL_ICONS[kind], tone: 'warn', text: subject, detail, lines: 2, open: { op: 'open-signal', kind, subject: about } };
}

function signalsView(source: ActivitySource): WidgetView {
  const { signals: found } = source;
  if (!found) return REVIEW_OFF;
  if (!found.length) return emptyView(source, 'Nothing stands out');
  return { state: 'ready', body: { kind: 'rows', rows: found.map(signalRow) }, count: `${found.length} · ${DAYS}`, total: found.length, ...readingNote(source) };
}

const signals: WidgetDef = { ...CATALOG.signals, sources: ['activity'], shape: 'rows', view: (input) => fromActivity(input, signalsView) };

// --- Tools and commands ---

function barsView(source: ActivitySource, bars: Bar[], none: string): WidgetView {
  if (!bars.length) return emptyView(source, none);
  return { state: 'ready', body: { kind: 'bars', bars, as: 'list' }, count: DAYS, ...readingNote(source) };
}

function toolsView(source: ActivitySource): WidgetView {
  const most = Math.max(...source.tools.map(({ count }) => count));
  return barsView(
    source,
    source.tools.map(({ tool, count, errors }): Bar => {
      const failed = errors ? ` · ${countText(errors, 'error')}` : '';
      return { key: tool, label: toolLabel(tool), share: count / most, text: `${numberText(count)}${failed}`, title: `${toolLabel(tool)}: ${countText(count, 'call')}${failed}`, open: ACTIVITY };
    }),
    NOTHING_DONE,
  );
}

const tools: WidgetDef = { ...CATALOG.tools, sources: ['activity'], shape: 'bars', view: (input) => fromActivity(input, toolsView) };

function commandBar({ target, count, errors, sessions }: ActivityCommand, most: number): Bar {
  const failed = errors ? `, ${numberText(errors)} failed` : '';
  return {
    key: target,
    label: shortTarget(target),
    share: count / most,
    text: numberText(count),
    title: `${target}: ${countText(count, 'time')} in ${countText(sessions, 'session')}${failed}`,
    open: ACTIVITY,
  };
}

function commandsView(source: ActivitySource): WidgetView {
  const most = Math.max(...source.commands.map(({ count }) => count));
  return barsView(
    source,
    source.commands.map((command) => commandBar(command, most)),
    'No commands yet',
  );
}

const commands: WidgetDef = { ...CATALOG.commands, sources: ['activity'], shape: 'bars', view: (input) => fromActivity(input, commandsView) };

// --- Reviews of the harness ---

/** What the last review proposed, each todo with its tick, and the way to its session. */
function reviewRows({ sessionId, todos }: ActivityReview, { day, ticked }: { day: string; ticked: ReadonlyMap<string | undefined, boolean> }): Row[] {
  const rows = todos.map(({ id, text, ...todo }): Row => {
    const done = ticked.get(id) ?? todo.done;
    return { key: id, icon: 'todo', text, check: { done, action: { op: 'set-plan-item', id, done: !done } } };
  });
  return [
    ...rows,
    {
      key: 'review',
      icon: 'session',
      text: 'Open the review',
      ...(!rows.length && { state: 'no todo proposed' }),
      open: { op: 'open-session', id: sessionId, title: `Review of ${day}` },
    },
  ];
}

function reviewsView({ reviews: all }: ActivitySource, input: WidgetInput): WidgetView {
  if (!all) return REVIEW_OFF;
  const last = all.at(0);
  if (!last) return { state: 'empty', text: 'No review yet', act: { label: 'Review now', action: { op: 'review-activity' }, confirm: `${REVIEW_QUESTION.title}\n${REVIEW_QUESTION.message}` } };
  const day = dateText(Date.parse(last.at), input.now);
  // The activity is read again some time after the plan: a tick made now is in the plan already.
  const ticked = new Map((softSource(input, 'plan')?.todos ?? []).map(({ id, done }) => [id, done]));
  return { state: 'ready', body: { kind: 'rows', rows: reviewRows(last, { day, ticked }) }, count: `${day} · ${countText(last.sessions, 'session')}` };
}

const reviews: WidgetDef = { ...CATALOG.reviews, sources: ['activity', 'plan'], shape: 'rows', view: (input) => fromActivity(input, (source) => reviewsView(source, input)) };

export { commands, reviews, signals, tools, totals };
