// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The rows of the Plan tab (a phase, with its items) and of the Todos tab (a todo), as the legacy
// buildPhaseRow and buildTodoRow drew them: a checkbox that ticks the line through set-plan-item,
// the text (double-click edits it), the sessions that worked on it, and a Start button that opens a
// menu of CLIs with the item as the session's first prompt.
import { useDrawState } from './draw';
import { flushSync } from 'react-dom';
import type { ReactElement } from 'react';
import { Icon } from '../../ui/Icon';
import { PICONS } from '../../ui/icons';
import { mountIsland } from '../../app/mount';
import { Checkbox } from './form-bits';
import { EditableText } from './InlineEdit';
import { LinkedBadge } from './LinkedBadge';
import { own } from './tabs-calls';
import type { PlanData, PlanItem, PlanPhase, PlanTabState } from './plan-model';
import type { ShellProject } from './shell-state';
import { alertOnTarget } from '../../ui/overlay-target';

/** Tick a line through main; on an error the box goes back and the field is usable again. Resolves true when it was saved. */
async function tick(project: ShellProject, kind: string, line: number, box: HTMLInputElement, setBusy: (busy: boolean) => void): Promise<boolean> {
  setBusy(true);
  const result = await window.api.setPlanItem(project.id, kind, line, box.checked) as { error?: string } | undefined;
  if (result?.error) { alertOnTarget(result.error); flushSync(() => setBusy(false)); box.checked = !box.checked; return false; }
  return true;
}

// ---- a phase ----

interface PhaseModel {
  project: ShellProject;
  state: PlanTabState;
  data: PlanData;
  phase: PlanPhase;
}

/** Whether the next phase is this one. */
const isNextPhase = (data: PlanData, phase: PlanPhase): boolean => !!(data.plan?.next && data.plan.next.line === phase.line);

/** The next phase opens by default; the user can still fold it. */
export function phaseStartsOpen(state: PlanTabState, data: PlanData, phase: PlanPhase): boolean {
  // The fold set is made with the first phase row (idempotent).
  if (!state.collapsed) state.collapsed = new Set();
  return phase.items.length > 0 && ((isNextPhase(data, phase) && !state.collapsed.has(phase.line)) || state.expanded.has(phase.line));
}

export const phaseClass = (data: PlanData, phase: PlanPhase, expanded: boolean): string =>
  'ws-phase' + (phase.done ? ' done' : '') + (isNextPhase(data, phase) ? ' next' : '') + (expanded ? ' expanded' : '');

interface PhaseBodyProps extends PhaseModel {
  expanded: boolean;
  /** The head was clicked: fold or unfold (the caller keeps `expanded`). */
  onToggle(open: boolean): void;
}

/** What a phase row holds: its head and, when it has items, their list. */
export function PhaseRowBody({ project, state, data, phase, expanded, onToggle }: PhaseBodyProps): ReactElement {
  const hasItems = phase.items.length > 0;
  const isNext = isNextPhase(data, phase);
  const [busy, setBusy] = useDrawState(false);
  const toggle = (): void => {
    const open = !expanded;
    if (open) { state.expanded.add(phase.line); state.collapsed?.delete(phase.line); }
    else { state.expanded.delete(phase.line); state.collapsed?.add(phase.line); }
    onToggle(open);
  };
  return (
    <>
      <div className="ws-phase-head" onClick={hasItems ? toggle : undefined}>
        <Checkbox
          className="ws-phase-box"
          ticked={!!phase.done}
          title={phase.done ? 'Mark the phase as not done' : 'Mark the whole phase as done'}
          disabled={busy}
          onClick={e => e.stopPropagation()}
          onChange={async e => {
            if (await tick(project, 'plan', phase.line, e.currentTarget, setBusy)) await own.reloadPlanAndRender(project, state);
          }}
        />
        <span className="ws-phase-title">{phase.title}</span>
        <span className="ws-phase-meta">{hasItems ? `${phase.ticked}/${phase.items.length}` : (isNext ? 'next' : '')}</span>
        <LinkedBadge data={data} kind="plan" text={phase.title} />
        <span className="ws-flex"></span>
        {!phase.done ? (
          <button
            type="button"
            className="ws-ghost ws-ghost--sm ws-phase-start"
            title={`Start a session on "${phase.title}"`}
            onClick={e => { e.stopPropagation(); own.showStartItemMenu(project, 'plan', phase.title, own.phasePrompt(data, phase), e.currentTarget); }}
          >
            <Icon svg={PICONS.play(11)} />
            <span>Start</span>
          </button>
        ) : null}
        {hasItems ? <span className="ws-phase-chevron"><Icon svg={expanded ? PICONS.chevronDown(11) : PICONS.chevronRight(11)} /></span> : null}
      </div>
      {hasItems ? (
        <div className="ws-phase-items">
          {phase.items.map(item => <PhaseItem key={item.line} project={project} state={state} data={data} phase={phase} item={item} />)}
        </div>
      ) : null}
    </>
  );
}

function PhaseItem({ project, state, data, phase, item }: PhaseModel & { item: PlanItem }): ReactElement {
  const [busy, setBusy] = useDrawState(false);
  return (
    <div className={'ws-todo ws-phase-item' + (item.done ? ' done' : '')}>
      <Checkbox
        ticked={item.done}
        disabled={busy}
        onChange={async e => {
          if (await tick(project, 'plan', item.line, e.currentTarget, setBusy)) await own.reloadPlanAndRender(project, state);
        }}
      />
      <EditableText project={project} kind="plan" item={item} afterSave={() => own.loadProjectPlan(project)} />
      <LinkedBadge data={data} kind="plan" text={item.text} />
      {!item.done ? (
        <button
          type="button"
          className="ws-item-start"
          title="Start a session on this item"
          onClick={e => {
            e.preventDefault();
            e.stopPropagation();
            const prompt = `Work on this item from phase "${phase.title}" of the plan. The tracker is ${data.trackerPath}.\n\n${item.text}\n\nWhen it is done, tick it in the tracker.`;
            own.showStartItemMenu(project, 'plan', item.text, prompt, e.currentTarget);
          }}
        ><Icon svg={PICONS.play(10)} /></button>
      ) : null}
    </div>
  );
}

/** A phase of the Plan tab. */
export function PhaseRow(props: PhaseModel): ReactElement {
  const [expanded, setExpanded] = useDrawState(() => phaseStartsOpen(props.state, props.data, props.phase));
  return (
    <div className={phaseClass(props.data, props.phase, expanded)}>
      <PhaseRowBody {...props} expanded={expanded} onToggle={setExpanded} />
    </div>
  );
}

/** A phase row as an element of its own (legacy buildPhaseRow): the row is the root's container, so its class follows the fold. */
export function buildPhaseRow(project: ShellProject, state: PlanTabState, phase: PlanPhase, _index?: number): HTMLElement {
  const data = state.data!;
  const row = document.createElement('div');
  const draw = (expanded: boolean): void => {
    row.className = phaseClass(data, phase, expanded);
    mountIsland(row, <PhaseRowBody project={project} state={state} data={data} phase={phase} expanded={expanded} onToggle={draw} />, { sync: true });
  };
  draw(phaseStartsOpen(state, data, phase));
  return row;
}

// ---- a todo ----

interface TodoModel {
  project: ShellProject;
  state: PlanTabState;
  item: PlanItem;
}

const todoClass = (item: PlanItem): string => 'ws-todo' + (item.done ? ' done' : '');

/** What a todo row of the Todos tab holds. */
export function TodoRowBody({ project, state, item }: TodoModel): ReactElement {
  const data = state.data!;
  const [busy, setBusy] = useDrawState(false);
  return (
    <>
      <Checkbox
        ticked={item.done}
        title={item.done ? 'Mark open' : 'Mark done'}
        disabled={busy}
        onChange={async e => {
          if (!await tick(project, 'todos', item.line, e.currentTarget, setBusy)) return;
          await own.loadProjectFiles(project, { force: true });
          await own.reloadPlanAndRender(project, state);
        }}
      />
      <EditableText project={project} kind="todos" item={item} afterSave={() => own.loadProjectFiles(project, { force: true })} />
      <LinkedBadge data={data} kind="todos" text={item.text} />
      {!item.done ? (
        <button
          type="button"
          className="ws-item-start"
          title="Start a session on this todo"
          onClick={e => {
            e.preventDefault();
            e.stopPropagation();
            own.showStartItemMenu(project, 'todos', item.text, own.todoPrompt(data, item), e.currentTarget);
          }}
        ><Icon svg={PICONS.play(10)} /></button>
      ) : null}
    </>
  );
}

export function TodoRow(props: TodoModel): ReactElement {
  return <div className={todoClass(props.item)}><TodoRowBody {...props} /></div>;
}

/** A todo row as an element of its own (legacy buildTodoRow): the row is the root's container. */
export function buildTodoRow(project: ShellProject, state: PlanTabState, item: PlanItem): HTMLElement {
  const line = document.createElement('div');
  line.className = todoClass(item);
  mountIsland(line, <TodoRowBody project={project} state={state} item={item} />, { sync: true });
  return line;
}
