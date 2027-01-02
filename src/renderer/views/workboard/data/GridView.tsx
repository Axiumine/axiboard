// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The table view: the records as rows of a grid, of which only those in sight are drawn.
import { useVirtualizer } from '@tanstack/react-virtual';
import { useEffect, useMemo, useRef, useState } from 'react';
import type { ReactElement } from 'react';
import type { Property, TableRecord } from '../../../../../shared/src/workboard/data/model';
import { columnsOf } from '../../../../../shared/src/workboard/data/schema';
import type { Open } from './context';
import { GridHeader } from './GridHeader';
import { GridRow, type RowActions } from './GridRow';
import { Ico } from './icons';
import { recordsIn, type Line } from './rows';
import { useGrid } from './use-grid';
import { widthOf } from './view-ops';

const ROW = 32;

interface Props {
  open: Open;
  lines: readonly Line[];
  onOpen: (id: string) => void;
  onNew: () => void;
}

const keyOf = (line: Line | undefined, index: number): string => {
  if (!line) return String(index);
  return 'record' in line ? `${line.record.id}-${index}` : `group-${line.group.key}`;
};

interface LineProps {
  line: Line | undefined;
  start: number;
  columns: readonly Property[];
  widths: ReadonlyMap<string, number>;
  /** Given to the line of the chosen cell only. */
  grid: ReturnType<typeof useGrid> | null;
  actions: RowActions;
}

function GridLine({ line, start, columns, widths, grid, actions }: Readonly<LineProps>): ReactElement | null {
  if (!line) return null;
  const style = { transform: `translateY(${start}px)` };
  if (!('record' in line)) {
    return (
      <div className="wbd-row wbd-group" role="row" style={style}>
        <span className="wbd-group-name">
          {line.group.name} <em>{line.group.records.length}</em>
        </span>
      </div>
    );
  }
  const editor = grid?.editing ? { typed: grid.editing.typed, onCommit: grid.commit, onCancel: grid.cancel } : null;
  return (
    <div className="wbd-row" role="row" style={style}>
      <GridRow record={line.record} columns={columns} widths={widths} chosen={grid?.cell?.property ?? null} editor={editor} actions={actions} />
    </div>
  );
}

export function GridView({ open, lines, onOpen, onNew }: Readonly<Props>): ReactElement {
  const scroll = useRef<HTMLDivElement>(null);
  const [resizing, setResizing] = useState<{ id: string; width: number } | null>(null);
  const columns = useMemo(() => columnsOf(open.state.def.properties, open.view), [open.state.def, open.view]);
  const records = useMemo<TableRecord[]>(() => recordsIn(lines), [lines]);
  const widths = useMemo(() => new Map(columns.map((property) => [property.id, resizing?.id === property.id ? resizing.width : widthOf(open.view, property)])), [columns, open.view, resizing]);
  const grid = useGrid({ open, columns, records, onOpen });
  const rows = useVirtualizer({ count: lines.length, getScrollElement: () => scroll.current, estimateSize: () => ROW, overscan: 8 });
  const chosenIndex = grid.cell ? lines.findIndex((line) => 'record' in line && line.record.id === grid.cell?.record) : -1;
  const column = grid.cell?.property;

  // The chosen cell stays in sight as the keys move it.
  useEffect(() => {
    if (chosenIndex < 0) return;
    rows.scrollToIndex(chosenIndex, { align: 'auto' });
    scroll.current?.querySelector('[data-wbd-cell="chosen"]')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }, [chosenIndex, column, rows]);

  const total = [...widths.values()].reduce((sum, width) => sum + width, 40);
  return (
    <div ref={scroll} className="wbd-grid" role="grid" aria-label={open.state.def.name} aria-rowcount={records.length + 1} tabIndex={0} onFocus={grid.start} onKeyDown={grid.onKeyDown} onCopy={grid.onCopy} onPaste={grid.onPaste}>
      <div style={{ minWidth: total }}>
        <GridHeader open={open} columns={columns} widths={widths} onResize={(id, width) => setResizing(width === null ? null : { id, width })} />
        <div className="wbd-rows" style={{ height: rows.getTotalSize() }}>
          {rows.getVirtualItems().map((item) => (
            <GridLine key={keyOf(lines[item.index], item.index)} line={lines[item.index]} start={item.start} columns={columns} widths={widths} grid={item.index === chosenIndex ? grid : null} actions={grid.actions} />
          ))}
        </div>
        {!open.state.readOnly && (
          <button type="button" className="wbd-new" onClick={onNew}>
            <Ico name="plus" size={13} /> New record
          </button>
        )}
      </div>
    </div>
  );
}
