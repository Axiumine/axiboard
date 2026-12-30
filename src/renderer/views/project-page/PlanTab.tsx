// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Plan tab (the phases of the plan) and the Todos tab (the todos, open first, the done ones on
// request), as the legacy renderPhasesBody and renderTodosBody drew them. Since 1.5 the plan is in
// Axiboard's database, and it is only phases, items and todos: a phase is added with + Phase,
// edited, moved, archived and deleted from its "…" menu, what is done is in the archive at the foot,
// listed while Show archived is ticked, and the banners above the card (PlanBanners.tsx)
// say what the move left to do. A draw redraws the same
// tree (draw.tsx): the elements stay, the Add field and the busy boxes start afresh as in a new
// tree, an inline edit that is open stays open.
import { useDrawState } from './draw';
import type { ReactElement } from 'react';
import { Icon } from '../../ui/Icon';
import { PICONS } from '../../ui/icons';
import { alertOnTarget } from '../../ui/overlay-target';
import { archived } from '../../../../shared/src/plan-entries';
import { Checkbox } from './form-bits';
import { TodoInput } from './InlineEdit';
import { PhaseRow, TodoRow } from './PlanRows';
import { PlanBanners } from './PlanBanners';
import { showPlanMenu } from './plan-actions';
import { own } from './tabs-calls';
import { active, changePlan, keepShowsArchived, planReadOnly, showsArchived } from './plan-model';
import type { PlanData, PlanItem, PlanSummary, PlanTabState } from './plan-model';
import type { ShellProject } from './shell-state';

/** What the tab shows before the first answer from main. */
export function PlanLoading({ tab }: Readonly<{ tab: string }>): ReactElement {
  return (
    <div className="ws-plan">
      <div className="ws-card-text muted">{tab === 'todos' ? 'Loading the todos…' : 'Loading the plan…'}</div>
    </div>
  );
}

interface TabProps {
  project: ShellProject;
  state: PlanTabState;
  /** Draw the tab again (renderTodosBody on the same body). */
  redraw: () => void;
}

/** The "…" button of a tab's card: Export as Markdown, Open the backup folder. */
function PlanMenuButton({ project, state, redraw, id }: Readonly<TabProps & { id: string }>): ReactElement {
  return (
    <button type="button" className="ws-ghost ws-ghost--sm" id={id} title="Export, backup" onClick={(e) => showPlanMenu(project, state, e.currentTarget, redraw)}>
      <Icon svg={PICONS.dots(11)} />
    </button>
  );
}

/** The tick that lists the archived phases at the foot of the Plan tab: one choice for every project, kept. */
function ShowArchived({ project, state, redraw }: Readonly<TabProps>): ReactElement {
  return (
    <label className="ws-plan-show" title="List the phases that are done, or that were archived by hand, under the active ones">
      <Checkbox
        id="plan-show-archived"
        ticked={showsArchived()}
        onChange={(e) => {
          const show = e.currentTarget.checked;
          keepShowsArchived(show);
          redraw();
          if (show && !hasArchive(state)) void own.reloadPlanAndRender(project, state);
        }}
      />
      <span>Show archived</span>
    </label>
  );
}

/** Whether the last answer has the archived phases, not only their count. */
const hasArchive = (state: PlanTabState): boolean => !!state.data?.plan?.phases.some((phase) => phase.archivedAt);

/** The foot of the Plan tab: the archived phases. */
function ArchivedPhases({ project, state, data, redraw }: Readonly<TabProps & { data: PlanData }>): ReactElement {
  const phases = archived(data.plan?.phases);
  return (
    <div className="ws-archive" id="plan-archive">
      <div className="ws-archive-head">
        <span>Archived</span>
        <span className="ws-phase-meta">{data.archive?.phases}</span>
      </div>
      {!phases.length ? <div className="ws-card-text muted">Loading the archive…</div> : null}
      {phases.map((phase) => (
        <PhaseRow key={phase.id} project={project} state={state} data={data} phase={phase} redraw={redraw} />
      ))}
    </div>
  );
}

/** The plan as the summary the tab draws from, empty before the first answer. */
const planOf = (data: PlanData | null | undefined): PlanSummary => data?.plan || { phases: [], done: 0, total: 0, next: null };

/** What the tab says of a plan with no phase. */
const noPlanText = (data: PlanData | null): string =>
  planReadOnly(data)
    ? // Still in its files (see the banner): nothing can be added here yet.
      'No plan yet.'
    : 'No plan yet. Ask a session for one: it adds the phases and their items into Axiboard, or add a phase with + Phase.';

/** Whether the field of a new phase is open. */
const isAddingPhase = (state: PlanTabState): boolean => !planReadOnly(state.data) && state.adding === 'phase';

/** The active phases; in their place the error, or that there is no plan (nothing while its first phase is being typed). */
function phaseList({ project, state, redraw }: Readonly<TabProps>): ReactElement | null {
  if (state.error) return <div className="ws-card-text muted">{state.error}</div>;
  const data = state.data;
  const plan = planOf(data);
  const addingPhase = isAddingPhase(state);
  if (!data || !plan.total) return addingPhase ? null : <div className="ws-card-text muted">{noPlanText(data)}</div>;
  const phases = active(plan.phases);
  return (
    <>
      {!phases.length && !addingPhase ? <div className="ws-card-text muted">No active phase: what is done is in the archive.</div> : null}
      {phases.map((phase) => (
        <PhaseRow key={phase.id ?? phase.line} project={project} state={state} data={data} phase={phase} redraw={redraw} />
      ))}
    </>
  );
}

/** The active phases, or what says there are none; the field of a new phase at the foot. */
function PhasesBody({ project, state, redraw }: Readonly<TabProps>): ReactElement {
  return (
    <div className="ws-phases" id="ws-phases">
      {phaseList({ project, state, redraw })}
      {isAddingPhase(state) ? (
        <TodoInput
          placeholder="A new phase"
          onCancel={() => {
            state.adding = null;
            redraw();
          }}
          onSubmit={async (text, release) => {
            const error = await changePlan(project, [{ op: 'add_phase', text }]);
            if (error) {
              alertOnTarget(error);
              release();
              return;
            }
            state.adding = null;
            await own.reloadPlanAndRender(project, state);
          }}
        />
      ) : null}
    </div>
  );
}

/** The button that asks for a new phase at the end of the plan. */
function AddPhaseButton({ state, redraw }: Readonly<Pick<TabProps, 'state' | 'redraw'>>): ReactElement {
  return (
    <button
      type="button"
      className="ws-ghost ws-ghost--sm"
      id="plan-phase-add"
      title="Add a phase at the end"
      onClick={() => {
        state.adding = 'phase';
        redraw();
      }}
    >
      <Icon svg={PICONS.plus(11)} />
      <span>Phase</span>
    </button>
  );
}

/** The plan on screen when it has archived phases, else null. */
const planWithArchive = (state: PlanTabState): PlanData | null => (!state.error && state.data?.archive?.phases ? state.data : null);

/** The Plan tab: the phases of the plan. */
export function PhasesView({ project, state, redraw }: Readonly<TabProps>): ReactElement {
  const data = state.data;
  const readOnly = planReadOnly(data);
  const plan = planOf(data);
  const pct = plan.total ? Math.round((plan.done / plan.total) * 100) : 0;
  const withArchive = planWithArchive(state);
  return (
    <div className="ws-plan">
      <PlanBanners project={project} state={state} tab="plan" redraw={redraw} />
      <div className="ws-card ws-plan-card">
        <div className="ws-card-h">
          <span className="ws-card-title">Plan</span>
          <span className="ws-card-meta">{plan.total ? `${plan.done} of ${plan.total} phases` : ''}</span>
          <span className="ws-flex"></span>
          {withArchive ? <ShowArchived project={project} state={state} redraw={redraw} /> : null}
          {!readOnly && !state.error ? <AddPhaseButton state={state} redraw={redraw} /> : null}
          <PlanMenuButton project={project} state={state} redraw={redraw} id="plan-more" />
        </div>
        {plan.total ? (
          <div className="ws-progress">
            <div className="ws-progress-fill" style={{ width: `${pct}%` }}></div>
          </div>
        ) : null}
        <PhasesBody project={project} state={state} redraw={redraw} />
        {withArchive && showsArchived() ? <ArchivedPhases project={project} state={state} data={withArchive} redraw={redraw} /> : null}
      </div>
    </div>
  );
}

/** The todos the tab was given, those open, and how many are done: the archived ones are counted apart, as they are in `todos` only once Show done asked for them. */
function todoCounts(data: PlanData | null | undefined): { todos: PlanItem[]; open: PlanItem[]; archived: number; doneCount: number } {
  const todos = data?.todos || [];
  const archived = data?.archive?.todos ?? 0;
  return { todos, open: todos.filter((t) => !t.done), archived, doneCount: active(todos).filter((t) => t.done).length + archived };
}

/** The note of the Todos card: how many are open, and how many are done. */
function todoNote(open: number, done: number): string {
  const openPart = open ? `${open} open` : '';
  const donePart = done ? ` · ${done} done` : '';
  return `${openPart}${donePart}`;
}

/** The todos asked for, or what says there are none; the field of a new one first. */
function TodosBody({ project, state, redraw, adding, stopAdding }: Readonly<TabProps & { adding: boolean; stopAdding: () => void }>): ReactElement {
  const { todos, archived, open } = todoCounts(state.data);
  const shown = state.showDone ? todos : open;
  return (
    <div className="ws-todos" id="ws-plan-todos">
      {adding ? (
        <TodoInput
          onCancel={stopAdding}
          onSubmit={async (text, release) => {
            if (await own.appendTodo(project, text)) {
              await own.loadProjectPlan(project);
              redraw();
            } else release();
          }}
        />
      ) : null}
      {state.error ? (
        <div className="ws-card-text muted">{state.error}</div>
      ) : (
        <>
          {!shown.length ? <div className="ws-card-text muted">{todos.length || archived ? 'Everything is done.' : 'Nothing open. Any session can add a todo, or add one here.'}</div> : null}
          {shown.map((item) => (
            <TodoRow key={item.id ?? item.line} project={project} state={state} item={item} />
          ))}
        </>
      )}
    </div>
  );
}

/** The Todos tab: the todos, open first, the done ones on request. */
export function TodosView({ project, state, redraw }: Readonly<TabProps>): ReactElement {
  const readOnly = planReadOnly(state.data);
  const { todos, open, archived, doneCount } = todoCounts(state.data);
  const [adding, setAdding] = useDrawState(false);
  const showDone = (): void => {
    state.showDone = !state.showDone;
    redraw();
    if (state.showDone && archived && !todos.some((t) => t.archivedAt)) void own.reloadPlanAndRender(project, state);
  };
  return (
    <div className="ws-plan">
      <PlanBanners project={project} state={state} tab="todos" redraw={redraw} />
      <div className="ws-card ws-plan-card">
        <div className="ws-card-h">
          <span className="ws-card-title">Todos</span>
          <span className="ws-card-meta">{todoNote(open.length, doneCount)}</span>
          <span className="ws-flex"></span>
          {doneCount ? (
            <button type="button" className="ws-ghost ws-ghost--sm ws-ghost--muted" id="plan-todo-done" onClick={showDone}>
              {state.showDone ? 'Hide done' : `Show ${doneCount} done`}
            </button>
          ) : null}
          {!readOnly ? (
            <button type="button" className="ws-ghost ws-ghost--sm" id="plan-todo-add" onClick={() => setAdding(true)}>
              <Icon svg={PICONS.plus(11)} />
              <span>Add</span>
            </button>
          ) : null}
          <PlanMenuButton project={project} state={state} redraw={redraw} id="plan-todos-more" />
        </div>
        <TodosBody project={project} state={state} redraw={redraw} adding={adding} stopAdding={() => setAdding(false)} />
      </div>
    </div>
  );
}
