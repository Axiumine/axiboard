// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Plan and Todos tabs of a project.
import type { Phase, ProjectPlan } from '@axiboard/shared/remote/dto';
import { useState, type ReactNode } from 'react';
import { useCommands } from '../../ui/command-registry';
import type { KeyBinding, ViewProps, ViewTarget } from '../../ui/contract';
import { useKeys, useShell } from '../../ui/hooks';
import { Bar } from '../../ui/bar';
import { List, Message, State } from '../../ui/kit';
import { preference, usePreference } from '../../ui/preferences';
import { projectOf } from '../../ui/target';
import { useFollowOnce } from '../../ui/use-follow-once';
import { Banners, useBannerKeys, useSaid } from './banners';
import { useFactoryRows } from './factory';
import { usePlanSessions } from './links';
import { emptyText, hiddenCount, listRow, partTitle, phaseKey, planRows, rowKey, type PlanChoices, type PlanPart, type PlanRow } from './model';
import { usePlan, type PlanActions } from './use-plan';

interface Cursor {
  readonly row: PlanRow | undefined;
  readonly choices: PlanChoices;
  readonly toggle: (row: PlanRow) => void;
  readonly toggleDone: () => void;
}

/** The keys that change the row the cursor is on. */
function rowKeys(row: PlanRow, actions: PlanActions): KeyBinding[] {
  const keys: KeyBinding[] = [
    { key: 'space', label: 'tick', run: () => actions.toggle(row) },
    { key: 'e', label: 'edit', run: () => actions.edit(row) },
    { key: 'x', label: 'delete', run: () => actions.remove(row) },
    { key: 's', label: 'start', run: () => actions.start(row) },
    { key: 'shift+up', label: 'move', run: () => actions.move(row, -1) },
    { key: 'shift+down', run: () => actions.move(row, 1) },
  ];
  const { startWith, duel, handOver } = actions;
  if (startWith) keys.push({ key: 'shift+s', label: 'start with', run: () => startWith(row) });
  if (duel) keys.push({ key: 't', label: 'two agents', run: () => duel(row) });
  if (handOver) keys.push({ key: 'h', label: 'hand over tonight', run: () => handOver(row) });
  if (row.kind === 'phase') keys.push({ key: 'r', label: row.phase.archivedAt ? 'unarchive' : 'archive', run: () => actions.archive(row) });
  const lessons = actions.lessonsOf(row);
  if (lessons) keys.push({ key: 'd', label: 'draw the lessons', run: lessons });
  return keys;
}

function viewKeys(part: PlanPart, cursor: Cursor, actions: PlanActions): KeyBinding[] {
  const { row, choices, toggleDone } = cursor;
  const keys: KeyBinding[] = [
    { key: 'a', label: 'add', run: () => actions.add(row) },
    { key: 'v', label: `${choices.showDone ? 'hide' : 'show'} ${part === 'plan' ? 'archived' : 'done'}`, run: toggleDone },
  ];
  if (part === 'plan') keys.push({ key: 'shift+a', label: 'add phase', run: actions.addPhase });
  return row ? [...rowKeys(row, actions), ...keys] : keys;
}

/** The archived phases are listed until the user hides them, one choice for every project, as on the desktop. */
const SHOWS_ARCHIVED = preference<boolean>('planShowArchived', true, (stored) => (typeof stored === 'boolean' ? stored : undefined));

/** The done todos show on request, the archived phases as chosen. */
function useShowDone(part: PlanPart): [boolean, (shown: boolean) => void] {
  const [archived, setArchived] = usePreference(SHOWS_ARCHIVED);
  const [done, setDone] = useState(false);
  return part === 'plan' ? [archived, setArchived] : [done, setDone];
}

/** What the user chose to see, and where the cursor is. */
function useCursorRow(data: ProjectPlan | undefined, part: PlanPart) {
  const [toggled, setToggled] = useState<ReadonlyMap<string, boolean>>(new Map());
  const [showDone, setShowDone] = useShowDone(part);
  const [selected, setSelected] = useState<string | null>(null);
  const choices = { toggled, showDone };
  const rows = data ? planRows(data, part, choices) : [];
  const toggle = (row: PlanRow): void => {
    if (row.kind === 'phase') setToggled(new Map(toggled).set(phaseKey(row.phase), !row.open));
  };
  const row = rows.find((one) => rowKey(one) === selected) ?? rows[0];
  const cursor: Cursor = { row, choices, toggle, toggleDone: () => setShowDone(!showDone) };
  /** Opens a phase and puts the cursor on it; one of the archive shows the archive too, as on the desktop. */
  const show = (phase: Phase): void => {
    if (phase.archivedAt) setShowDone(true);
    setToggled((was) => new Map(was).set(phaseKey(phase), true));
    setSelected(`phase:${phaseKey(phase)}`);
  };
  return { cursor, rows, selected, select: (one: PlanRow) => setSelected(rowKey(one)), show };
}

/** Asked for a phase, as by the Overview: it is opened and selected, once the plan is read. */
function useWantedPhase(focusOn: ViewTarget['focusOn'], data: ProjectPlan | undefined, show: (phase: Phase) => void): void {
  const { dialogs } = useShell();
  useFollowOnce(focusOn, data ? focusOn?.['phase'] : undefined, (wanted) => {
    const found = data?.plan.phases.find((phase) => phase.id === wanted);
    if (found) show(found);
    else dialogs.notice('This phase is no longer in the plan.', 'error');
  });
}

function PlanHead({ data, part }: Readonly<{ data: ProjectPlan; part: PlanPart }>): ReactNode {
  const hidden = hiddenCount(data, part);
  const { done, total } = data.plan;
  return (
    <>
      <Message text={partTitle(data, part) + (hidden ? ` · ${hidden} in the archive` : '')} />
      {part === 'plan' && total ? (
        <box paddingLeft={1} flexShrink={0}>
          <Bar share={done / total} width={24} text={`${Math.round((done / total) * 100)}%`} />
        </box>
      ) : null}
    </>
  );
}

/** "New" of the desktop on these tabs: a phase or a todo. A plan that can only be read has none. */
function useNewCommand(part: PlanPart, data: (ProjectPlan & { error?: string }) | undefined, actions: PlanActions): void {
  const add = { id: 'new', label: part === 'plan' ? 'New phase…' : 'New todo…', group: 'Project', run: () => actions.add(undefined) };
  useCommands(data && !data.error ? [add] : []);
}

function PlanList({ target, focused, part }: Readonly<ViewProps & { part: PlanPart }>): ReactNode {
  const projectId = projectOf(target);
  const { plan, actions, apply } = usePlan(projectId, part);
  const { cursor, rows, selected, select, show } = useCursorRow(plan.data, part);
  const said = useSaid(projectId, part);
  const sessions = usePlanSessions(plan.data, part, said.writers.length > 0);
  const factory = useFactoryRows(projectId);
  useWantedPhase(target.focusOn, plan.data, show);
  useNewCommand(part, plan.data, actions);
  const banners = useBannerKeys({ projectId, part, data: plan.data, apply, reload: plan.reload });
  const opened = cursor.row && sessions.linkedTo(cursor.row).length ? cursor.row : null;
  const linked: KeyBinding[] = opened ? [{ key: 'o', label: 'sessions', run: () => sessions.open(opened) }] : [];
  useKeys(focused, [...viewKeys(part, cursor, actions), ...factory.keysOf(cursor.row), ...linked, ...banners]);
  const rowOf = (row: PlanRow) => listRow(row, { factory: factory.factOf(row), sessions: sessions.linkedTo(row).length });
  return (
    <State of={plan}>
      {(data) => (
        <box flexDirection="column" flexGrow={1} flexShrink={1} flexBasis={0} minHeight={1}>
          <PlanHead data={data} part={part} />
          <Banners data={data} said={said} known={sessions.known} />
          {data.error ? <Message text={data.error} tone="danger" /> : null}
          <List items={rows} keyOf={rowKey} row={rowOf} focused={focused} selected={selected} onSelect={select} {...(part === 'plan' ? { onOpen: cursor.toggle } : {})} empty={emptyText(data, part)} />
        </box>
      )}
    </State>
  );
}

export function PlanView(props: ViewProps): ReactNode {
  return <PlanList {...props} part="plan" />;
}

export function TodosView(props: ViewProps): ReactNode {
  return <PlanList {...props} part="todos" />;
}
