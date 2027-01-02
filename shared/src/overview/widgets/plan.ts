// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// plan.ts — the widgets of the Plan tab.
//
// Shared with the phone app (@axiboard/shared): no DOM, no Node.
import { active, archived } from '../../plan-entries';
import type { Phase, ProjectPlan } from '../../remote/dto';
import { CATALOG } from '../catalog';
import type { PlanSession, PlanSessionsSource, PlanSource } from '../sources-plan';
import type { Action, Row, Tone, WidgetView } from '../types';
import { fromSources } from '../view-state';
import { agoText } from '../when';
import type { WidgetDef } from '../widget';
import { countingNote, entryRow, isReadOnly, readOnlyNote, undatedText, weekAt } from './plan-entry';
import { countOf, nameOf } from './session-words';

/** The phase the plan is at: the first one that is not done, of those not in the archive. */
const currentPhase = ({ plan }: ProjectPlan): Phase | undefined => active(plan.phases).find(({ done }) => !done);

/** Why there is no phase to go on with. One that was put in the archive by hand may not be done. */
function noPhaseText({ plan: { phases } }: ProjectPlan): string {
  if (!phases.length) return 'No plan yet';
  return phases.every(({ done }) => done) ? 'Every phase is done' : 'No active phase';
}

/** The Plan tab, on that phase. */
const openPhase = (phase: Phase | undefined): Action => ({ op: 'open-tab', tab: 'plan', ...(phase?.id !== undefined && { view: phase.id }) });

function planView(plan: ProjectPlan): WidgetView {
  const { done, total } = plan.plan;
  if (!total) return { state: 'empty', text: 'No plan yet' };
  const current = currentPhase(plan);
  const share = done / total;
  return {
    state: 'ready',
    // Rounded down: 100% is for a plan that is all done.
    body: { kind: 'bars', as: 'list', bars: [{ key: 'done', label: 'Done', share, text: `${Math.floor(share * 100)}%`, open: openPhase(current) }] },
    count: `${done} of ${countOf(total, 'phase')}`,
    note: current ? `Next: ${current.title}` : noPhaseText(plan),
  };
}

/** A phase with nothing left to tick is not done until someone says so. */
function closingRow({ id, items }: Phase): Row | undefined {
  if (id === undefined || items.some(({ done }) => !done)) return undefined;
  const text = items.length ? 'Mark the phase as done' : 'No items yet: mark the phase as done';
  return { key: `close:${id}`, icon: 'phase', text, check: { done: false, action: { op: 'set-plan-item', id, done: true } } };
}

function phaseView(plan: ProjectPlan): WidgetView {
  const current = currentPhase(plan);
  if (!current) return { state: 'empty', text: noPhaseText(plan) };
  const canChange = !isReadOnly(plan);
  const closing = canChange ? closingRow(current) : undefined;
  const rows = [...current.items.map((item) => entryRow(item, { file: 'plan', canChange })), ...(closing ? [closing] : [])];
  const count = current.items.length;
  return {
    state: 'ready',
    body: { kind: 'rows', heading: current.title, rows },
    ...(count > 0 && { count: `${current.ticked} of ${countOf(count, 'item')}` }),
    total: rows.length,
    ...(!canChange && { note: readOnlyNote('plan') }),
  };
}

function howIs({ done }: Phase, isCurrent: boolean): [string, Tone] {
  if (done) return ['done', 'good'];
  return isCurrent ? ['active', 'busy'] : ['to do', 'neutral'];
}

/** “4/6 active”: the count is in the state, as a narrow card has no other place for it. */
function phaseRow(phase: Phase, isCurrent: boolean): Row {
  const [word, tone] = howIs(phase, isCurrent);
  const items = phase.items.length ? `${phase.ticked}/${phase.items.length} ` : '';
  return { key: phase.id ?? `line:${phase.line}`, icon: phase.done ? 'check' : 'phase', tone, text: phase.title, state: `${items}${word}`, open: openPhase(phase) };
}

function phasesView(plan: ProjectPlan): WidgetView {
  const phases = active(plan.plan.phases);
  if (!phases.length) return { state: 'empty', text: noPhaseText(plan) };
  const current = currentPhase(plan);
  const waiting = phases.filter((phase) => !phase.done && phase !== current).length;
  const counts: [number, string][] = [
    [plan.plan.done, 'done'],
    [current ? 1 : 0, 'active'],
    [waiting, 'to do'],
  ];
  return {
    state: 'ready',
    body: { kind: 'rows', rows: phases.map((phase) => phaseRow(phase, phase === current)) },
    count: counts
      .filter(([count]) => count > 0)
      .map(([count, word]) => `${count} ${word}`)
      .join(', '),
    total: phases.length,
    ...(isReadOnly(plan) && { note: readOnlyNote('plan') }),
  };
}

const STATES: Readonly<Record<PlanSession['state'], { state?: string; tone?: Tone; button: string }>> = {
  working: { state: 'working', tone: 'busy', button: 'Open' },
  waiting: { state: 'needs you', tone: 'warn', button: 'Answer' },
  open: { state: 'open', button: 'Open' },
  closed: { button: 'Open' },
};

function sessionRow({ sessionId, title, state, isAwaiting, item, startedAt }: PlanSession, now: number): Row {
  const { button, ...said } = STATES[state];
  const open: Action = { op: 'open-session', id: sessionId };
  const when = agoText(startedAt, now);
  return {
    key: sessionId,
    icon: 'session',
    ...said,
    ...(isAwaiting && { state: 'awaiting' }),
    text: nameOf(title),
    open,
    ...(item !== null && { detail: item }),
    ...(when && { meta: when }),
    buttons: [{ label: button, action: open }],
  };
}

function sessionsView({ sessions, total }: PlanSessionsSource, now: number): WidgetView {
  if (!sessions.length) return { state: 'empty', text: 'No session started from the plan' };
  const working = sessions.filter(({ state }) => state === 'working').length;
  return {
    state: 'ready',
    body: { kind: 'rows', rows: sessions.map((session) => sessionRow(session, now)) },
    ...(working > 0 && { count: `${working} working` }),
    total,
  };
}

/** A phase or an item that was closed, with its time. */
interface Closed {
  key: string;
  phase: Phase;
  text: string;
  isPhase: boolean;
  at: number;
  by: string | null;
}

/** The last closed first. A phase that was closed with its last item comes before it. */
function closedIn({ plan }: ProjectPlan): Closed[] {
  const all = plan.phases.flatMap((phase) => [
    { key: `phase:${phase.id}`, phase, text: phase.title, isPhase: true, done: phase.done, doneAt: phase.doneAt, by: phase.doneBy ?? null },
    ...phase.items.map(({ id, text, done, doneAt, doneBy }) => ({ key: `item:${id}`, phase, text, isPhase: false, done, doneAt, by: doneBy ?? null })),
  ]);
  return all.flatMap(({ done, doneAt, ...entry }) => (done && doneAt ? { ...entry, at: Date.parse(doneAt) } : [])).sort((a, b) => b.at - a.at);
}

/** The phases that are done and nobody knows since when, as the Plan tab has them: those in use, then the archive. */
const undatedPhases = ({ plan: { phases } }: ProjectPlan): Phase[] => [...active(phases), ...archived(phases)].filter(({ done, doneAt }) => done && !doneAt);

/** An item that is done and nobody knows since when is not told: there may be hundreds, in no order. */
const hasUndatedItems = ({ plan }: ProjectPlan): boolean => plan.phases.some(({ items }) => items.some(({ done, doneAt }) => done && !doneAt));

/** More than a card has room for. */
const LISTED = 50;
/** Fewer than these are told with why there are so few; more of them need the line for themselves. */
const FEW = 3;

const phaseText = (title: string): string => `Phase: ${title}`;

function closedRow({ key, phase, text, isPhase, at, by }: Closed, { closers }: PlanSource, now: number): Row {
  return {
    key,
    icon: isPhase ? 'phase' : 'check',
    tone: 'good',
    text: isPhase ? phaseText(text) : text,
    detail: by === null ? 'you' : (closers[by] ?? 'a session'),
    lines: 1,
    meta: agoText(at, now),
    open: openPhase(phase),
  };
}

const undatedRow = (phase: Phase): Row => ({ key: `phase:${phase.id ?? phase.line}`, icon: 'phase', tone: 'good', text: phaseText(phase.title), state: 'done', open: openPhase(phase) });

/** Why nothing is told, when some items may be done. */
function noneText(plan: PlanSource): string {
  if (!hasUndatedItems(plan)) return 'Nothing finished yet';
  if (isReadOnly(plan)) return undatedText('plan');
  return plan.since ? `Nothing finished since ${plan.since.day}` : 'Nothing finished yet';
}

/** Under phases that have no date and nothing else, from when there is a count would be the count of nothing. */
function doneNote(plan: PlanSource, dated: number): { note?: string } {
  if (isReadOnly(plan)) return { note: readOnlyNote('plan') };
  return dated > 0 && dated < FEW && hasUndatedItems(plan) ? countingNote(plan) : {};
}

function doneView(plan: PlanSource, now: number): WidgetView {
  const closed = closedIn(plan);
  const undated = undatedPhases(plan);
  if (!closed.length && !undated.length) return { state: 'empty', text: noneText(plan) };
  const week = plan.weeks[weekAt(plan.weeks, now)]?.at ?? Infinity;
  const lately = closed.filter(({ at }) => at >= week).length;
  return {
    state: 'ready',
    body: { kind: 'rows', rows: [...closed.map((entry) => closedRow(entry, plan, now)), ...undated.map(undatedRow)].slice(0, LISTED) },
    ...(lately > 0 && { count: `${lately} this week` }),
    total: closed.length + undated.length,
    ...doneNote(plan, closed.length),
  };
}

const plan: WidgetDef = {
  ...CATALOG.plan,
  sources: ['plan'],
  shape: 'bars',
  view: (input) => fromSources(input, ['plan'], (sources) => planView(sources.plan)),
};

const phase: WidgetDef = {
  ...CATALOG.phase,
  sources: ['plan'],
  shape: 'rows',
  view: (input) => fromSources(input, ['plan'], (sources) => phaseView(sources.plan)),
};

const phases: WidgetDef = {
  ...CATALOG.phases,
  sources: ['plan'],
  shape: 'rows',
  view: (input) => fromSources(input, ['plan'], (sources) => phasesView(sources.plan)),
};

const plansessions: WidgetDef = {
  ...CATALOG.plansessions,
  sources: ['planSessions'],
  shape: 'rows',
  view: (input) => fromSources(input, ['planSessions'], (sources) => sessionsView(sources.planSessions, input.now)),
};

const plandone: WidgetDef = {
  ...CATALOG.plandone,
  sources: ['plan'],
  shape: 'rows',
  view: (input) => fromSources(input, ['plan'], (sources) => doneView(sources.plan, input.now)),
};

export { closedIn, openPhase, phase, phases, plan, plandone, plansessions };
