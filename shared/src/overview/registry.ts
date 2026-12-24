// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// registry.ts — the widgets that can be drawn, and the view of each.
//
// Shared with the phone app (@axiboard/shared): no DOM, no Node.
import type { WidgetId } from './catalog';
import { isWidgetId } from './layout';
import type { SourceName } from './sources';
import type { WidgetView } from './types';
import { withTime } from './view-state';
import type { WidgetDef, WidgetInput } from './widget';
import { commands, reviews, signals, tools, totals } from './widgets/activity';
import { costly, costmodel, costweek } from './widgets/activity-costs';
import { board, factory, fjobs, fmode, fneeds, freport } from './widgets/factory';
import { added, brief, memorymd, pinned, recentfiles } from './widgets/files';
import { gitlab, myreviews, prs } from './widgets/forge';
import { issues, myissues, overlap } from './widgets/forge-lists';
import { cihealth, deploys, runs } from './widgets/forge-runs';
import { changes, graph, heat, repos } from './widgets/git';
import { hg } from './widgets/hg';
import { kpi } from './widgets/kpi';
import { coverage, hotspots, kgraph, langs } from './widgets/knowledge';
import { context, nextstep, quiet, working } from './widgets/live-sessions';
import { phase, phases, plan, plandone, plansessions } from './widgets/plan';
import { preload, stale } from './widgets/preload';
import { actions, memory, note, quota, schedules, tasks } from './widgets/project';
import { landed, queue, rejected } from './widgets/queue';
import { changed, later, recent, squads, tracks, unread } from './widgets/session-lists';
import { waiting } from './widgets/sessions';
import { folders, lsp, setup, space } from './widgets/settings';
import { quicktodo, todos, todotrend } from './widgets/todos';
import { cleanup, worktrees } from './widgets/worktrees';

/** Partial until every widget of the catalogue has its definition. */
const WIDGETS: Partial<Record<WidgetId, WidgetDef>> = {
  kpi,
  actions,
  note,
  tasks,
  schedules,
  quota,
  memory,
  tracks,
  working,
  waiting,
  nextstep,
  recent,
  unread,
  quiet,
  context,
  later,
  squads,
  changed,
  plan,
  phase,
  phases,
  plansessions,
  plandone,
  todos,
  quicktodo,
  todotrend,
  repos,
  changes,
  graph,
  worktrees,
  cleanup,
  prs,
  myreviews,
  overlap,
  issues,
  myissues,
  runs,
  cihealth,
  deploys,
  gitlab,
  heat,
  hg,
  queue,
  rejected,
  landed,
  factory,
  board,
  fneeds,
  fjobs,
  fmode,
  freport,
  recentfiles,
  added,
  memorymd,
  pinned,
  brief,
  totals,
  costweek,
  costmodel,
  costly,
  signals,
  tools,
  commands,
  reviews,
  kgraph,
  hotspots,
  langs,
  coverage,
  preload,
  stale,
  lsp,
  folders,
  setup,
  space,
};

/** What a widget reads; nothing for one of a newer version. */
const sourcesOf = (id: string): readonly SourceName[] => (isWidgetId(id) && WIDGETS[id]?.sources) || [];

/** Where the app that draws logs why a widget failed: nothing here can. */
type Report = (id: WidgetId, error: unknown) => void;

function tell(report: Report | undefined, id: WidgetId, error: unknown): void {
  try {
    report?.(id, error);
  } catch {
    // The widget shows its error all the same.
  }
}

/** The view of a widget. It never throws: a widget that fails shows an error, and the others are not touched. */
function viewOf(id: WidgetId, input: WidgetInput, report?: Report): WidgetView {
  const widget = WIDGETS[id];
  if (!widget) return { state: 'error', text: 'This widget is not available.' };
  try {
    return withTime(widget.view(input), input, widget.sources);
  } catch (error) {
    tell(report, id, error);
    return { state: 'error', text: 'Could not show this widget.' };
  }
}

export { WIDGETS, sourcesOf, viewOf };
