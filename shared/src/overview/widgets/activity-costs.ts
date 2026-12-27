// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// activity-costs.ts — the widgets of what the project's sessions cost: by week, by model, and the sessions that cost the most.
// What was paid for by use and what is an estimate are told apart, and never added together (cost.ts).
//
// Shared with the phone app (@axiboard/shared): no DOM, no Node.
import { cliLabel } from '../../activity-text';
import { ACTIVITY_OFF, TURN_ON } from '../activity-off';
import { CATALOG } from '../catalog';
import { byKind, costDetail, costHint, costLine, kindTotal, type KindTotal } from '../cost';
import type { ActivityCosts, ActivitySource, CostWeek, ModelCost, SessionCost } from '../sources-activity';
import type { Bar, Row, WidgetView } from '../types';
import { fromSources } from '../view-state';
import { monthOf, weekLabel, type FirstDay } from '../when';
import type { WidgetDef, WidgetInput } from '../widget';
import { ACTIVITY, DAYS, emptyView, readingNote } from './activity-words';

const NO_COSTS = 'No costs yet';

/** The view of the costs, when the project counts them. */
function fromCosts(input: WidgetInput, build: (costs: ActivityCosts, source: ActivitySource) => WidgetView): WidgetView {
  return fromSources(input, ['activity'], ({ activity: source }) => (source.costs ? build(source.costs, source) : { state: 'off', text: ACTIVITY_OFF.cost, act: TURN_ON }));
}

// --- By week ---

/** “2026-12-22” is the same day wherever the app runs. */
function firstDayOf({ week }: CostWeek): FirstDay {
  const [year = 0, month = 1, day = 1] = week.split('-').map(Number);
  return { day, month: monthOf(new Date(year, month - 1, day)) };
}

const COLUMNS = { paid: 'Paid', estimated: 'Estimated' } as const;

type Kind = keyof typeof COLUMNS;

interface CountedWeek extends Partial<Record<Kind, KindTotal>> {
  key: string;
  day: FirstDay;
  hint: string;
}

function countWeek(week: CostWeek): CountedWeek {
  const { paid, estimated } = byKind(week.parts);
  return {
    key: week.week,
    day: firstDayOf(week),
    hint: costHint(week.parts),
    ...(paid.length > 0 && { paid: kindTotal(paid, false) }),
    ...(estimated.length > 0 && { estimated: kindTotal(estimated, true) }),
  };
}

function weekTitle({ day: { day, month }, paid, estimated, hint }: CountedWeek, isLast: boolean): string {
  const name = isLast ? 'This week' : `Week of ${month} ${day}`;
  const costs = [paid?.all, estimated?.all].filter(Boolean).join(', ') || 'no costs';
  return [`${name}: ${costs}`, hint].filter(Boolean).join('. ');
}

/** What was paid and what is an estimate side by side, on one scale; one column when all the weeks are of one kind, which is said beside the title. */
function weekView({ weeks }: ActivityCosts, source: ActivitySource): WidgetView {
  const counted = weeks.map(countWeek);
  const kinds = (['paid', 'estimated'] as const).filter((kind) => counted.some((week) => week[kind]));
  const first = kinds.at(0);
  const second = kinds.at(1);
  if (!first) return emptyView(source, NO_COSTS);
  const most = Math.max(...counted.flatMap(({ paid, estimated }) => [paid?.usd ?? 0, estimated?.usd ?? 0]));
  const columnOf = (week: CountedWeek, kind: Kind): { share: number; text: string } => ({ share: most ? (week[kind]?.usd ?? 0) / most : 0, text: week[kind]?.text ?? '$0' });
  const bars = counted.map((week, index): Bar => ({
    key: week.key,
    label: weekLabel(week.day, counted[index - 1]?.day, counted[index + 1]?.day),
    ...columnOf(week, first),
    ...(second && { second: columnOf(week, second) }),
    title: weekTitle(week, index === counted.length - 1),
    open: ACTIVITY,
  }));
  return {
    state: 'ready',
    body: { kind: 'bars', as: 'columns', bars, ...(second && { series: [COLUMNS[first], COLUMNS[second]] as const }) },
    count: second ? `${weeks.length} weeks` : `${first} · ${weeks.length} weeks`,
    ...readingNote(source),
  };
}

const costweek: WidgetDef = { ...CATALOG.costweek, sources: ['activity'], shape: 'bars', view: (input) => fromCosts(input, weekView) };

// --- By model ---

/** The names of the models of Claude all begin the same: the rest tells them apart, and is what a narrow card has room for. */
const shortModel = (model: string): string => model.replace(/^claude-/, '');

/** A model that two CLIs use is there for each of them, as they may be paid for in two ways. */
function modelBar(cost: ModelCost, { most, isTwice }: { most: number; isTwice: boolean }): Bar {
  const { model, cli, usd } = cost;
  const nameOf = (name: string): string => (isTwice ? `${cliLabel(cli)} · ${name}` : name);
  const text = costLine(cost);
  return { key: `${cli}:${model}`, label: nameOf(shortModel(model)), share: most ? usd / most : 0, text, title: `${nameOf(model)}: ${text}. ${costHint([cost])}`, open: ACTIVITY };
}

function modelView({ models }: ActivityCosts, source: ActivitySource): WidgetView {
  if (!models.length) return emptyView(source, NO_COSTS);
  const most = Math.max(...models.map(({ usd }) => usd));
  const bars = models.map((cost) => modelBar(cost, { most, isTwice: models.filter(({ model }) => model === cost.model).length > 1 }));
  return { state: 'ready', body: { kind: 'bars', bars, as: 'list' }, count: DAYS, ...readingNote(source) };
}

const costmodel: WidgetDef = { ...CATALOG.costmodel, sources: ['activity'], shape: 'bars', view: (input) => fromCosts(input, modelView) };

// --- By session ---

const sessionRow = (cost: SessionCost): Row => ({
  key: cost.sessionId,
  icon: 'session',
  text: cost.title,
  state: costLine(cost),
  detail: costDetail(cost),
  open: { op: 'open-session', id: cost.sessionId, title: cost.title },
});

function costlyView({ sessions, total }: ActivityCosts, source: ActivitySource): WidgetView {
  if (!sessions.length) return emptyView(source, NO_COSTS);
  return { state: 'ready', body: { kind: 'rows', rows: sessions.map(sessionRow) }, count: DAYS, total, ...readingNote(source) };
}

const costly: WidgetDef = { ...CATALOG.costly, sources: ['activity'], shape: 'rows', view: (input) => fromCosts(input, costlyView) };

export { costly, costmodel, costweek };
