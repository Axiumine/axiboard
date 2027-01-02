// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The chosen cell of the grid, what is being written in it, and what the keys and the clipboard do.
import { useCallback, useMemo, useState } from 'react';
import type { ClipboardEvent, KeyboardEvent } from 'react';
import type { Property, TableRecord } from '../../../../../shared/src/workboard/data/model';
import { toText } from '../../../../../shared/src/workboard/data/text';
import { make, type Open } from './context';
import { setOps, type Commit } from './editing';
import type { Step } from './CellEditor';
import { gridAction, type GridAction } from './grid-keys';
import type { RowActions } from './GridRow';
import { pasteOps } from './paste';

export interface Cell {
  record: string;
  property: string;
}
interface Grid {
  open: Open;
  columns: readonly Property[];
  records: readonly TableRecord[];
  onOpen: (id: string) => void;
}

const STEPS: Readonly<Record<Step, readonly [number, number]>> = { stay: [0, 0], down: [1, 0], right: [0, 1], left: [0, -1] };
const clamp = (value: number, most: number): number => Math.max(0, Math.min(value, most - 1));

function placeOf({ columns, records }: Grid, cell: Cell | null): { row: number; column: number } {
  return { row: records.findIndex(({ id }) => id === cell?.record), column: columns.findIndex(({ id }) => id === cell?.property) };
}

/** The cell some rows and columns away, within the table. */
function cellAway(grid: Grid, cell: Cell | null, [rows, across]: readonly [number, number]): Cell | null {
  const { row, column } = placeOf(grid, cell);
  const record = grid.records[clamp(row + rows, grid.records.length)];
  const property = grid.columns[clamp(column + across, grid.columns.length)];
  return record && property ? { record: record.id, property: property.id } : null;
}

const write = (grid: Grid, record: TableRecord, property: Property, commit: Commit): void => {
  make(grid.open, setOps(record, property, commit), 'Changed.');
};

const canWrite = (open: Open, of: Property | undefined): of is Property => of !== undefined && of.readOnly !== true && !open.state.readOnly;

const focusGrid = (): void => {
  document.querySelector<HTMLElement>('.wbd-grid')?.focus({ preventScroll: true });
};

/** The cell that is chosen and what is being written in it. */
function useChosenCell(grid: Grid) {
  const [cell, setCell] = useState<Cell | null>(null);
  const [editing, setEditing] = useState<{ typed?: string | undefined } | null>(null);
  const record = grid.records.find(({ id }) => id === cell?.record);
  const property = grid.columns.find(({ id }) => id === cell?.property);
  const edit = (on: TableRecord, of: Property, typed?: string): void => {
    if (!canWrite(grid.open, of)) return;
    setCell({ record: on.id, property: of.id });
    if (of.type === 'checkbox') write(grid, on, of, { value: on.values[of.id] !== true });
    else setEditing({ typed });
  };
  const commit = (given: Commit, step: Step): void => {
    if (record && property) write(grid, record, property, given);
    setEditing(null);
    setCell(cellAway(grid, cell, STEPS[step]));
    focusGrid();
  };
  const cancel = (): void => {
    setEditing(null);
    focusGrid();
  };
  return { cell, setCell, editing, setEditing, record, property, edit, commit, cancel };
}

type Chosen = ReturnType<typeof useChosenCell>;

function run(grid: Grid, chosen: Chosen, action: GridAction): void {
  const { cell, record, property } = chosen;
  const { model } = grid.open;
  if (action.do === 'move') chosen.setCell(cellAway(grid, cell, [action.rows, action.columns]));
  else if (action.do === 'undo') void model.undo();
  else if (action.do === 'redo') void model.redo();
  else if (!record || !property) return;
  else if (action.do === 'open') grid.onOpen(record.id);
  else if (action.do !== 'clear') chosen.edit(record, property, action.do === 'edit' ? action.typed : undefined);
  else if (canWrite(grid.open, property)) write(grid, record, property, { value: null });
}

/** The keys and the clipboard, while nothing is being written. */
function inputOf(grid: Grid, chosen: Chosen) {
  const { editing, record, property, cell } = chosen;
  const onKeyDown = (event: KeyboardEvent): void => {
    if (editing) return;
    const action = gridAction(event, property?.type ?? '');
    if (!action) return;
    event.preventDefault();
    event.stopPropagation();
    run(grid, chosen, action);
  };
  const onCopy = (event: ClipboardEvent): void => {
    if (editing || !record || !property) return;
    event.preventDefault();
    event.clipboardData.setData('text/plain', toText(property, record.values[property.id]));
  };
  const onPaste = (event: ClipboardEvent): void => {
    const { open, records, columns } = grid;
    const text = event.clipboardData.getData('text/plain');
    if (editing || !text || !record || !property || open.state.readOnly) return;
    event.preventDefault();
    const { ops, skipped } = pasteOps(text, { records, columns, ...placeOf(grid, cell) });
    make(open, ops, 'Pasted.');
    if (skipped > 0) open.warn(`${skipped} pasted ${skipped === 1 ? 'value was' : 'values were'} left out: they do not fit their columns.`);
  };
  return { onKeyDown, onCopy, onPaste };
}

export function useGrid(grid: Grid) {
  const chosen = useChosenCell(grid);
  const { cell, setCell, setEditing, editing, edit, commit, cancel } = chosen;
  const { records, columns, onOpen } = grid;
  // The same functions for every row, so that a row that did not change is not drawn again.
  const [latest] = useState(() => ({ edit, onOpen }));
  latest.edit = edit;
  latest.onOpen = onOpen;
  const actions = useMemo<RowActions>(
    () => ({
      select: (on, of) => {
        setEditing(null);
        setCell({ record: on.id, property: of.id });
      },
      edit: (on, of) => latest.edit(on, of),
      open: (id) => latest.onOpen(id),
    }),
    [latest, setCell, setEditing],
  );
  const start = useCallback(() => {
    const [first] = records;
    const [column] = columns;
    setCell((now) => now ?? (first && column ? { record: first.id, property: column.id } : null));
  }, [records, columns, setCell]);
  return { cell, editing, actions, commit, cancel, ...inputOf(grid, chosen), start };
}
