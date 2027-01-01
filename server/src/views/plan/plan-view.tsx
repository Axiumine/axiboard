// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Plan and Todos tabs of a project.
import type { ProjectPlan } from '@axiboard/shared/remote/dto';
import { useState, type ReactNode } from 'react';
import type { KeyBinding, ViewProps } from '../../ui/contract';
import { useKeys } from '../../ui/hooks';
import { List, Message, State } from '../../ui/kit';
import { emptyText, hiddenCount, listRow, partTitle, phaseKey, planRows, rowKey, type PlanChoices, type PlanPart, type PlanRow } from './model';
import { usePlan, type PlanActions } from './use-plan';
import { projectOf } from '../../ui/target';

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

/** What the user chose to see, and where the cursor is. */
function useCursorRow(data: ProjectPlan | undefined, part: PlanPart): { cursor: Cursor; rows: PlanRow[]; select: (row: PlanRow) => void } {
  const [toggled, setToggled] = useState<ReadonlyMap<string, boolean>>(new Map());
  const [showDone, setShowDone] = useState(false);
  const [selected, setSelected] = useState<string | null>(null);
  const choices = { toggled, showDone };
  const rows = data ? planRows(data, part, choices) : [];
  const toggle = (row: PlanRow): void => {
    if (row.kind === 'phase') setToggled(new Map(toggled).set(phaseKey(row.phase), !row.open));
  };
  const row = rows.find((one) => rowKey(one) === selected) ?? rows[0];
  return { cursor: { row, choices, toggle, toggleDone: () => setShowDone(!showDone) }, rows, select: (one) => setSelected(rowKey(one)) };
}

function PlanList({ target, focused, part }: Readonly<ViewProps & { part: PlanPart }>): ReactNode {
  const { plan, actions } = usePlan(projectOf(target), part);
  const { cursor, rows, select } = useCursorRow(plan.data, part);
  useKeys(focused, viewKeys(part, cursor, actions));
  return (
    <State of={plan}>
      {(data) => (
        <box flexDirection="column" flexGrow={1} flexShrink={1} flexBasis={0} minHeight={1}>
          <Message text={partTitle(data, part) + (hiddenCount(data, part) ? ` · ${hiddenCount(data, part)} in the archive` : '')} />
          {data.error ? <Message text={data.error} tone="danger" /> : null}
          <List items={rows} keyOf={rowKey} row={listRow} focused={focused} onSelect={select} {...(part === 'plan' ? { onOpen: cursor.toggle } : {})} empty={emptyText(data, part)} />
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
