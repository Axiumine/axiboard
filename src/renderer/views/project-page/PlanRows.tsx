// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The rows of the Plan tab (a phase, with its items) and of the Todos tab (a todo), as the legacy
// buildPhaseRow and buildTodoRow drew them: a checkbox that ticks the entry (by its id through
// apply-plan-ops; by line through set-plan-item for a plan without ids), the text (double-click
// edits it), the sessions that worked on it, a Start button that opens a menu of CLIs with the item
// as the session's first prompt, and a "…" menu that edits, moves and deletes it. A plan that could
// not be moved into the database yet (store 'files') is only read: no tick, no edit, no menu.
import { canLearn, openLearnDialog } from '../agent-profiles/learn-dialog';
import { useDraw, useDrawState } from './draw';
import { useEffect, useRef } from 'react';
import { flushSync } from 'react-dom';
import type { ReactElement } from 'react';
import { Icon } from '../../ui/Icon';
import { PICONS } from '../../ui/icons';
import { mountIsland } from '../../app/mount';
import { Checkbox } from './form-bits';
import { EditableText, TodoInput } from './InlineEdit';
import type { EntryRef } from './InlineEdit';
import { LinkedBadge } from './LinkedBadge';
import { own } from './tabs-calls';
import { active, changePlan, itemPrompt, phaseKey, planReadOnly } from './plan-model';
import type { PlanData, PlanItem, PlanPhase, PlanTabState } from './plan-model';
import { applyAndReload, showEntryMenu } from './plan-actions';
import type { ShellProject } from './shell-state';
import { takeWantedPhase } from './wanted-phase';
import { alertOnTarget } from '../../ui/overlay-target';
import { RowFactoryMark } from '../factory/FactoryMark';

/** The answer the rows are drawn from: a row is built only once main has answered. */
function planOf(state: PlanTabState): PlanData {
  if (!state.data) throw new Error('The plan rows are drawn before the answer of main');
  return state.data;
}

/** Tick an entry through main; on an error the box goes back and the field is usable again. Resolves true when it was saved. */
async function tick({ project, kind, entry }: { project: ShellProject; kind: string; entry: { id?: string | undefined; line: number } }, box: HTMLInputElement, setBusy: (busy: boolean) => void): Promise<boolean> {
  setBusy(true);
  const error = entry.id ? await changePlan(project, [{ op: 'set_done', id: entry.id, done: box.checked }]) : (await window.api.setPlanItem(project.id, kind, entry.line, box.checked))?.error;
  if (error) {
    alertOnTarget(error);
    flushSync(() => setBusy(false));
    box.checked = !box.checked;
    return false;
  }
  return true;
}

/** Open the edit field of the text span in the row of `button`. */
function editInRow(entry: EntryRef, { button, row, text }: { button: Element; row: string; text: string }, afterSave: () => unknown): void {
  const span = button.closest(row)?.querySelector(text);
  if (span) own.editItemInline(entry, span, afterSave);
}

/** The "…" button of a row. */
function MoreButton({ className, onOpen }: Readonly<{ className: string; onOpen: (anchor: Element) => void }>): ReactElement {
  return (
    <button
      type="button"
      className={className}
      title="Edit, move or delete"
      onClick={(e) => {
        e.preventDefault();
        e.stopPropagation();
        onOpen(e.currentTarget);
      }}
    >
      <Icon svg={PICONS.dots(11)} />
    </button>
  );
}

interface ItemStartProps {
  project: ShellProject;
  source: 'plan' | 'todo';
  kind: 'plan' | 'todos';
  title: string;
  item: PlanItem;
  /** The session's first prompt, made at the click. */
  prompt: () => string;
}

/** The factory mark and the Start button of an item or a todo: a menu of CLIs with it as the session's first prompt. */
function ItemStart({ project, source, kind, title, item, prompt }: Readonly<ItemStartProps>): ReactElement {
  return (
    <>
      <RowFactoryMark projectId={project.id} source={source} id={item.id} />
      <button
        type="button"
        className="ws-item-start"
        title={title}
        onClick={(e) => {
          e.preventDefault();
          e.stopPropagation();
          own.showStartItemMenu(project, { kind, itemText: item.text, prompt: prompt() }, e.currentTarget);
        }}
      >
        <Icon svg={PICONS.play(10)} />
      </button>
    </>
  );
}

// ---- a phase ----

interface PhaseModel {
  project: ShellProject;
  state: PlanTabState;
  data: PlanData;
  phase: PlanPhase;
  /** Draw the tab again without reading the plan (an Add field opened or closed). */
  redraw?: () => void;
}

/** Whether the next phase is this one. */
const isNextPhase = (data: PlanData, phase: PlanPhase): boolean => {
  const next = data.plan?.next;
  if (!next) return false;
  return next.id !== undefined && phase.id !== undefined ? next.id === phase.id : next.line === phase.line;
};

/** The next phase opens by default; the user can still fold it. A phase whose Add field is open is open. */
export function phaseStartsOpen(state: PlanTabState, data: PlanData, phase: PlanPhase): boolean {
  // The fold set is made with the first phase row (idempotent).
  if (!state.collapsed) state.collapsed = new Set();
  if (phase.id !== undefined && state.adding === phase.id) return true;
  const key = phaseKey(phase);
  return phase.items.length > 0 && ((isNextPhase(data, phase) && !state.collapsed.has(key)) || state.expanded.has(key));
}

export const phaseClass = (data: PlanData, phase: PlanPhase, expanded: boolean): string => 'ws-phase' + (phase.done ? ' done' : '') + (isNextPhase(data, phase) ? ' next' : '') + (expanded ? ' expanded' : '');

interface PhaseBodyProps extends PhaseModel {
  expanded: boolean;
  /** The head was clicked: fold or unfold (the caller keeps `expanded`). */
  onToggle: (open: boolean) => void;
}

/** The phase as the entry its title edits. */
const titleItemOf = (phase: PlanPhase): PlanItem => ({ id: phase.id, line: phase.line, text: phase.title, done: phase.done });

interface PhaseMenu {
  project: ShellProject;
  state: PlanTabState;
  data: PlanData;
  phase: PlanPhase;
  /** The id of the phase: only a phase with one has a menu. */
  id: string;
  anchor: Element;
  /** Draw the tab again without reading the plan. */
  again: () => void;
}

/** Keep a phase unfolded, as the user left it. */
function keepOpen(state: PlanTabState, key: number | string): void {
  state.expanded.add(key);
  state.collapsed?.delete(key);
}

/** Keep a phase folded, as the user left it. */
function keepFolded(state: PlanTabState, key: number | string): void {
  state.expanded.delete(key);
  state.collapsed?.add(key);
}

/** "Draw the lessons…", of a phase that is done or archived. */
function lessonRows(projectId: string, { id, title, done, archivedAt }: PlanPhase) {
  if (!canLearn() || !id || !(done || archivedAt)) return [];
  return [{ label: 'Draw the lessons…', icon: PICONS.messages(13), onClick: () => openLearnDialog({ mode: 'lessons' as const, projectId, phaseId: id, phaseTitle: title }) }];
}

/** Open the "…" menu of a phase: rename, move, add an item, archive or unarchive, delete. */
function showPhaseMenu({ project, state, data, phase, id, anchor, again }: Readonly<PhaseMenu>): void {
  const isArchived = !!phase.archivedAt;
  const key = phaseKey(phase);
  // Its place is among the active ones; an archived phase has none.
  const phases = isArchived ? [phase] : active(data.plan?.phases);
  const archiveRow = {
    label: isArchived ? 'Unarchive' : 'Archive',
    icon: PICONS.archive(13),
    onClick: () => {
      void applyAndReload(project, state, [{ op: isArchived ? 'unarchive' : 'archive', id }]);
    },
  };
  const addItem = {
    label: 'Add an item',
    icon: PICONS.plus(13),
    onClick: () => {
      state.adding = phase.id;
      keepOpen(state, key);
      again();
    },
  };
  showEntryMenu({
    project,
    state,
    anchor,
    list: phases,
    index: phases.indexOf(phase),
    text: phase.title,
    tab: 'plan',
    moves: !isArchived,
    editLabel: 'Rename',
    deleteLabel: 'Delete the phase',
    first: [...lessonRows(project.id, phase), ...(isArchived ? [] : [addItem]), archiveRow],
    onEdit: () => editInRow({ project, kind: 'plan', item: titleItemOf(phase) }, { button: anchor, row: '.ws-phase-head', text: '.ws-phase-title' }, () => own.reloadPlanAndRender(project, state)),
  });
}

/** The Start button of a phase: a menu of CLIs with the phase as the session's first prompt. */
function PhaseStartButton({ project, data, phase }: Readonly<{ project: ShellProject; data: PlanData; phase: PlanPhase }>): ReactElement {
  return (
    <>
      <RowFactoryMark projectId={project.id} source="plan" id={phase.id} />
      <button
        type="button"
        className="ws-ghost ws-ghost--sm ws-phase-start"
        title={`Start a session on "${phase.title}"`}
        onClick={(e) => {
          e.stopPropagation();
          own.showStartItemMenu(project, { kind: 'plan', itemText: phase.title, prompt: own.phasePrompt(data, phase) }, e.currentTarget);
        }}
      >
        <Icon svg={PICONS.play(11)} />
        <span>Start</span>
      </button>
    </>
  );
}

/** Add an item to a phase from its Add field; on an error the field is usable again. */
async function addPhaseItem({ project, state, phaseId }: Readonly<{ project: ShellProject; state: PlanTabState; phaseId: string }>, text: string, release: () => void): Promise<void> {
  const error = await changePlan(project, [{ op: 'add_item', phase: phaseId, text }]);
  if (error) {
    alertOnTarget(error);
    release();
    return;
  }
  state.adding = null;
  await own.reloadPlanAndRender(project, state);
}

/** What a phase row says on the right of its title: the items ticked, or 'next' for the next phase. */
const phaseMetaText = (phase: PlanPhase, isNext: boolean): string => {
  if (phase.items.length > 0) return `${phase.ticked}/${phase.items.length}`;
  return isNext ? 'next' : '';
};

/** The chevron of a phase that has items. */
const PhaseChevron = ({ expanded }: Readonly<{ expanded: boolean }>): ReactElement => (
  <span className="ws-phase-chevron">
    <Icon svg={expanded ? PICONS.chevronDown(11) : PICONS.chevronRight(11)} />
  </span>
);

/** A phase's items, and the field that adds one while it is open. */
function PhaseItems({ project, state, data, phase, addingTo, again }: Readonly<PhaseModel & { addingTo: string | null; again: () => void }>): ReactElement {
  return (
    <div className="ws-phase-items">
      {phase.items.map((item) => (
        <PhaseItem key={item.id ?? item.line} project={project} state={state} data={data} phase={phase} item={item} />
      ))}
      {addingTo !== null ? (
        <TodoInput
          placeholder="A new item"
          onCancel={() => {
            state.adding = null;
            again();
          }}
          onSubmit={(text, release) => addPhaseItem({ project, state, phaseId: addingTo }, text, release)}
        />
      ) : null}
    </div>
  );
}

/** The phase whose Add field is open, when it is this one. */
function openAddField(state: PlanTabState, data: PlanData, phase: PlanPhase): string | null {
  const phaseId = phase.id;
  return !planReadOnly(data) && phaseId !== undefined && state.adding === phaseId ? phaseId : null;
}

/** The end of a phase's head: Start, the "…" menu and the chevron. */
function PhaseHeadTools({ project, state, data, phase, expanded, again }: Readonly<PhaseModel & { expanded: boolean; again: () => void }>): ReactElement {
  const readOnly = planReadOnly(data);
  const phaseId = phase.id;
  const isArchived = !!phase.archivedAt;
  return (
    <>
      {!phase.done && !isArchived ? <PhaseStartButton project={project} data={data} phase={phase} /> : null}
      {!readOnly && phaseId !== undefined ? <MoreButton className="ws-ghost ws-ghost--sm ws-phase-more" onOpen={(anchor) => showPhaseMenu({ project, state, data, phase, id: phaseId, anchor, again })} /> : null}
      {phase.items.length > 0 ? <PhaseChevron expanded={expanded} /> : null}
    </>
  );
}

/** Tick a phase, an item or a todo and, once that is saved, read the plan again and draw it. */
async function tickAndReload(asked: Readonly<{ project: ShellProject; state: PlanTabState; kind: string; entry: { id?: string | undefined; line: number } }>, box: HTMLInputElement, setBusy: (busy: boolean) => void): Promise<void> {
  if (await tick(asked, box, setBusy)) await own.reloadPlanAndRender(asked.project, asked.state);
}

/** What a phase row holds: its head and, when it has items, their list. */
export function PhaseRowBody({ project, state, data, phase, expanded, onToggle, redraw }: Readonly<PhaseBodyProps>): ReactElement {
  const readOnly = planReadOnly(data);
  const addingTo = openAddField(state, data, phase);
  const hasItems = phase.items.length > 0;
  const isNext = isNextPhase(data, phase);
  const [busy, setBusy] = useDrawState(false);
  const again =
    redraw ||
    (() => {
      void own.reloadPlanAndRender(project, state);
    });
  const key = phaseKey(phase);
  const toggle = (): void => {
    if (expanded) keepFolded(state, key);
    else keepOpen(state, key);
    onToggle(!expanded);
  };
  const titleItem = titleItemOf(phase);
  return (
    <>
      <div className="ws-phase-head" onClick={hasItems ? toggle : undefined}>
        <Checkbox
          className="ws-phase-box"
          ticked={phase.done}
          title={phase.done ? 'Mark the phase as not done' : 'Mark the whole phase as done'}
          disabled={busy || readOnly}
          onClick={(e) => e.stopPropagation()}
          onChange={(e) => {
            void tickAndReload({ project, state, kind: 'plan', entry: phase }, e.currentTarget, setBusy);
          }}
        />
        <EditableText project={project} kind="plan" item={titleItem} className="ws-phase-title" noDoubleClick />
        <span className="ws-phase-meta">{phaseMetaText(phase, isNext)}</span>
        <LinkedBadge data={data} kind="plan" text={phase.title} />
        <span className="ws-flex"></span>
        <PhaseHeadTools project={project} state={state} data={data} phase={phase} expanded={expanded} again={again} />
      </div>
      {hasItems || addingTo !== null ? <PhaseItems project={project} state={state} data={data} phase={phase} addingTo={addingTo} again={again} /> : null}
    </>
  );
}

function PhaseItem({ project, state, data, phase, item }: Readonly<PhaseModel & { item: PlanItem }>): ReactElement {
  const readOnly = planReadOnly(data);
  const [busy, setBusy] = useDrawState(false);
  const items = phase.items;
  return (
    <div className={'ws-todo ws-phase-item' + (item.done ? ' done' : '')}>
      <Checkbox
        ticked={item.done}
        disabled={busy || readOnly}
        onChange={(e) => {
          void tickAndReload({ project, state, kind: 'plan', entry: item }, e.currentTarget, setBusy);
        }}
      />
      <EditableText project={project} kind="plan" item={item} noDoubleClick={readOnly} afterSave={() => own.loadProjectPlan(project)} />
      <LinkedBadge data={data} kind="plan" text={item.text} />
      {!item.done ? <ItemStart project={project} source="plan" kind="plan" title="Start a session on this item" item={item} prompt={() => itemPrompt(data, phase, item)} /> : null}
      {!readOnly && item.id !== undefined ? (
        <MoreButton
          className="ws-item-more"
          onOpen={(anchor) =>
            showEntryMenu({
              project,
              state,
              anchor,
              list: items,
              index: items.indexOf(item),
              text: item.text,
              tab: 'plan',
              onEdit: () => editInRow({ project, kind: 'plan', item }, { button: anchor, row: '.ws-phase-item', text: '.ws-todo-text' }, () => own.loadProjectPlan(project)),
            })
          }
        />
      ) : null}
    </div>
  );
}

/** A phase of the Plan tab. The one another place asked for comes into sight, once. */
export function PhaseRow(props: Readonly<PhaseModel>): ReactElement {
  const { project, state, phase } = props;
  const [expanded, setExpanded] = useDrawState(() => phaseStartsOpen(state, props.data, phase));
  const row = useRef<HTMLDivElement>(null);
  const draw = useDraw();
  useEffect(() => {
    if (takeWantedPhase(project.id, phase.id)) row.current?.scrollIntoView({ block: 'nearest' });
  }, [draw, project.id, phase.id]);
  return (
    <div ref={row} className={phaseClass(props.data, phase, expanded)}>
      <PhaseRowBody {...props} expanded={expanded} onToggle={setExpanded} />
    </div>
  );
}

/** A phase row as an element of its own (legacy buildPhaseRow): the row is the root's container, so its class follows the fold. */
export function buildPhaseRow(project: ShellProject, state: PlanTabState, phase: PlanPhase): HTMLElement {
  const data = planOf(state);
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
export function TodoRowBody({ project, state, item }: Readonly<TodoModel>): ReactElement {
  const data = planOf(state);
  const readOnly = planReadOnly(data);
  const [busy, setBusy] = useDrawState(false);
  const todos = data.todos || [];
  return (
    <>
      <Checkbox
        ticked={item.done}
        title={item.done ? 'Mark open' : 'Mark done'}
        disabled={busy || readOnly}
        onChange={(e) => {
          void tickAndReload({ project, state, kind: 'todos', entry: item }, e.currentTarget, setBusy);
        }}
      />
      <EditableText project={project} kind="todos" item={item} noDoubleClick={readOnly} afterSave={() => own.loadProjectPlan(project)} />
      <LinkedBadge data={data} kind="todos" text={item.text} />
      {!item.done ? <ItemStart project={project} source="todo" kind="todos" title="Start a session on this todo" item={item} prompt={() => own.todoPrompt(data, item)} /> : null}
      {!readOnly && item.id !== undefined ? (
        <MoreButton
          className="ws-item-more"
          onOpen={(anchor) =>
            showEntryMenu({
              project,
              state,
              anchor,
              list: todos,
              index: todos.indexOf(item),
              text: item.text,
              tab: 'todos',
              onEdit: () => editInRow({ project, kind: 'todos', item }, { button: anchor, row: '.ws-todo', text: '.ws-todo-text' }, () => own.loadProjectPlan(project)),
            })
          }
        />
      ) : null}
    </>
  );
}

export function TodoRow(props: Readonly<TodoModel>): ReactElement {
  return (
    <div className={todoClass(props.item)}>
      <TodoRowBody {...props} />
    </div>
  );
}

/** A todo row as an element of its own (legacy buildTodoRow): the row is the root's container. */
export function buildTodoRow(project: ShellProject, state: PlanTabState, item: PlanItem): HTMLElement {
  const line = document.createElement('div');
  line.className = todoClass(item);
  mountIsland(line, <TodoRowBody project={project} state={state} item={item} />, { sync: true });
  return line;
}
