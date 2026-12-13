// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Plan tab (the phases of the plan, with its text a click away) and the Todos tab (the todos,
// open first, the done ones on request), as the legacy renderPhasesBody and renderTodosBody drew
// them. Since 1.5 the plan is in Axiboard's database: a phase is added with + Phase, edited, moved
// and deleted from its "…" menu, the text opens in the tab's own editor (PlanText.tsx), and the
// banners above the card (PlanBanners.tsx) say what the move left to do. A draw redraws the same
// tree (draw.tsx): the elements stay, the Add field and the busy boxes start afresh as in a new
// tree, an inline edit that is open stays open.
import { useDrawState } from './draw';
import type { ReactElement } from 'react';
import { Icon } from '../../ui/Icon';
import { PICONS } from '../../ui/icons';
import { alertOnTarget } from '../../ui/overlay-target';
import { TodoInput } from './InlineEdit';
import { PhaseRow, TodoRow } from './PlanRows';
import { PlanBanners } from './PlanBanners';
import { PlanTextView, openPlanText } from './PlanText';
import { showPlanMenu } from './plan-actions';
import { own } from './tabs-calls';
import { changePlan, planReadOnly } from './plan-model';
import type { PlanSummary, PlanTabState } from './plan-model';
import type { ShellProject } from './shell-state';

/** What the tab shows before the first answer from main. */
export function PlanLoading({ tab }: { tab: string }): ReactElement {
  return <div className="ws-plan"><div className="ws-card-text muted">{tab === 'todos' ? 'Loading the todos…' : 'Loading the plan…'}</div></div>;
}

interface TabProps {
  project: ShellProject;
  state: PlanTabState;
  /** Draw the tab again (renderTodosBody on the same body). */
  redraw(): void;
}

/** The "…" button of a tab's card: Export as Markdown, Open the backup folder. */
function PlanMenuButton({ project, state, redraw, id }: TabProps & { id: string }): ReactElement {
  return (
    <button type="button" className="ws-ghost ws-ghost--sm" id={id} title="Export, backup" onClick={e => showPlanMenu(project, state, e.currentTarget, redraw)}>
      <Icon svg={PICONS.dots(11)} />
    </button>
  );
}

/** The Plan tab: the phases of the plan, with its text a click away. */
export function PhasesView({ project, state, redraw }: TabProps): ReactElement {
  const data = state.data;
  if (state.view === 'text' && state.text) {
    return (
      <div className="ws-plan">
        <PlanBanners project={project} state={state} tab="plan" redraw={redraw} />
        <PlanTextView project={project} state={state} redraw={redraw} />
      </div>
    );
  }
  const readOnly = planReadOnly(data);
  const plan: PlanSummary = data?.plan || { phases: [], done: 0, total: 0, next: null };
  const pct = plan.total ? Math.round((plan.done / plan.total) * 100) : 0;
  const addingPhase = !readOnly && state.adding === 'phase';
  return (
    <div className="ws-plan">
      <PlanBanners project={project} state={state} tab="plan" redraw={redraw} />
      <div className="ws-card ws-plan-card">
        <div className="ws-card-h">
          <span className="ws-card-title">Plan</span>
          <span className="ws-card-meta">{plan.total ? `${plan.done} of ${plan.total} phases` : ''}</span>
          <span className="ws-flex"></span>
          <button type="button" className="ws-ghost ws-ghost--sm" id="plan-open-plan" title="The plan as written: its text, in the editor" onClick={() => { void openPlanText(project, state, redraw); }}>Plan text</button>
          {!readOnly && !state.error ? (
            <button type="button" className="ws-ghost ws-ghost--sm" id="plan-phase-add" title="Add a phase at the end" onClick={() => { state.adding = 'phase'; redraw(); }}>
              <Icon svg={PICONS.plus(11)} />
              <span>Phase</span>
            </button>
          ) : null}
          <PlanMenuButton project={project} state={state} redraw={redraw} id="plan-more" />
        </div>
        {plan.total ? <div className="ws-progress"><div className="ws-progress-fill" style={{ width: `${pct}%` }}></div></div> : null}
        <div className="ws-phases" id="ws-phases">
          {state.error ? (
            <div className="ws-card-text muted">{state.error}</div>
          ) : !plan.total ? (
            addingPhase ? null : (
              <div className="ws-card-text muted">{readOnly
                // Still in its files (see the banner): nothing can be added here yet.
                ? (data?.hasPlan ? 'The plan is written, but it has no phases yet.' : 'No plan yet.')
                : data?.hasPlan
                  ? 'The plan is written, but it has no phases yet. Ask a session to add them, or add one with + Phase.'
                  : 'No plan yet. Ask a session for one: it writes the plan and its phases into Axiboard.'}</div>
            )
          ) : (
            plan.phases.map(phase => <PhaseRow key={phase.id ?? phase.line} project={project} state={state} data={data!} phase={phase} redraw={redraw} />)
          )}
          {addingPhase ? (
            <TodoInput
              placeholder="A new phase"
              onCancel={() => { state.adding = null; redraw(); }}
              onSubmit={async (text, release) => {
                const error = await changePlan(project, [{ op: 'add_phase', text }]);
                if (error) { alertOnTarget(error); release(); return; }
                state.adding = null;
                await own.reloadPlanAndRender(project, state);
              }}
            />
          ) : null}
        </div>
      </div>
    </div>
  );
}

/** The Todos tab: the todos, open first, the done ones on request. */
export function TodosView({ project, state, redraw }: TabProps): ReactElement {
  const data = state.data;
  const readOnly = planReadOnly(data);
  const todos = data?.todos || [];
  const open = todos.filter(t => !t.done);
  const doneTodos = todos.filter(t => t.done);
  const [adding, setAdding] = useDrawState(false);
  const shown = state.showDone ? todos : open;
  return (
    <div className="ws-plan">
      <PlanBanners project={project} state={state} tab="todos" redraw={redraw} />
      <div className="ws-card ws-plan-card">
        <div className="ws-card-h">
          <span className="ws-card-title">Todos</span>
          <span className="ws-card-meta">{`${open.length ? `${open.length} open` : ''}${doneTodos.length ? ` · ${doneTodos.length} done` : ''}`}</span>
          <span className="ws-flex"></span>
          {doneTodos.length ? (
            <button type="button" className="ws-ghost ws-ghost--sm ws-ghost--muted" id="plan-todo-done" onClick={() => { state.showDone = !state.showDone; redraw(); }}>
              {state.showDone ? 'Hide done' : `Show ${doneTodos.length} done`}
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
        <div className="ws-todos" id="ws-plan-todos">
          {adding ? (
            <TodoInput
              onCancel={() => setAdding(false)}
              onSubmit={async (text, release) => {
                if (await own.appendTodo(project, text)) { await own.loadProjectPlan(project); redraw(); }
                else release();
              }}
            />
          ) : null}
          {state.error ? (
            <div className="ws-card-text muted">{state.error}</div>
          ) : (
            <>
              {!shown.length ? <div className="ws-card-text muted">{todos.length ? 'Everything is done.' : 'Nothing open. Any session can add a todo, or add one here.'}</div> : null}
              {shown.map(item => <TodoRow key={item.id ?? item.line} project={project} state={state} item={item} />)}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
