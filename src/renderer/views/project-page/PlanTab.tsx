// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Plan tab (the phases of plan-tracker.md, with plan.md and the tracker a click away) and the
// Todos tab (the lines of todos.md, open first, the done ones on request), as the legacy
// renderPhasesBody and renderTodosBody drew them. A draw redraws the same tree (draw.tsx): the
// elements stay, the Add field and the busy boxes start afresh as in a new tree, an inline edit
// that is open stays open.
import { useDrawState } from './draw';
import type { ReactElement } from 'react';
import { Icon } from '../../ui/Icon';
import { PICONS } from '../../ui/icons';
import { TodoInput } from './InlineEdit';
import { PhaseRow, TodoRow } from './PlanRows';
import { own } from './tabs-calls';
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

/** The Plan tab: the phases of plan-tracker.md, with plan.md and the tracker a click away. */
export function PhasesView({ project, state }: TabProps): ReactElement {
  const data = state.data;
  const plan: PlanSummary = data?.plan || { phases: [], done: 0, total: 0, next: null };
  const pct = plan.total ? Math.round((plan.done / plan.total) * 100) : 0;
  return (
    <div className="ws-plan">
      <div className="ws-card ws-plan-card">
        <div className="ws-card-h">
          <span className="ws-card-title">Plan</span>
          <span className="ws-card-meta">{plan.total ? `${plan.done} of ${plan.total} phases` : ''}</span>
          <span className="ws-flex"></span>
          <button type="button" className="ws-ghost ws-ghost--sm" id="plan-open-plan" title="The plan as written" onClick={() => own.openProjectFileInEditor(project, 'plan.md')}>plan.md</button>
          <button type="button" className="ws-ghost ws-ghost--sm" id="plan-open-tracker" title="The phases Axiboard reads" onClick={() => own.openProjectFileInEditor(project, 'plan-tracker.md')}>plan-tracker.md</button>
        </div>
        {plan.total ? <div className="ws-progress"><div className="ws-progress-fill" style={{ width: `${pct}%` }}></div></div> : null}
        <div className="ws-phases" id="ws-phases">
          {state.error ? (
            <div className="ws-card-text muted">{state.error}</div>
          ) : !plan.total ? (
            <div className="ws-card-text muted">{data?.hasPlan
              ? 'plan.md is written, but plan-tracker.md has no phases yet. Ask a session to keep the tracker up to date, or add phases to it as "## Phase 1: …" headings with "- [ ]" items.'
              : 'No plan yet. Ask a session for one: it writes plan.md and keeps the phases in plan-tracker.md.'}</div>
          ) : (
            plan.phases.map(phase => <PhaseRow key={phase.line} project={project} state={state} data={data!} phase={phase} />)
          )}
        </div>
      </div>
    </div>
  );
}

/** The Todos tab: the lines of todos.md, open first, the done ones on request. */
export function TodosView({ project, state, redraw }: TabProps): ReactElement {
  const data = state.data;
  const todos = data?.todos || [];
  const open = todos.filter(t => !t.done);
  const doneTodos = todos.filter(t => t.done);
  const [adding, setAdding] = useDrawState(false);
  const shown = state.showDone ? todos : open;
  return (
    <div className="ws-plan">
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
          <button type="button" className="ws-ghost ws-ghost--sm" id="plan-open-todos" title="The todos as written" onClick={() => own.openProjectFileInEditor(project, 'todos.md')}>todos.md</button>
          <button type="button" className="ws-ghost ws-ghost--sm" id="plan-todo-add" onClick={() => setAdding(true)}>
            <Icon svg={PICONS.plus(11)} />
            <span>Add</span>
          </button>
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
              {!shown.length ? <div className="ws-card-text muted">{todos.length ? 'Everything is done.' : 'Nothing open. Any session can add to todos.md, or add one here.'}</div> : null}
              {shown.map(item => <TodoRow key={item.line} project={project} state={state} item={item} />)}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
