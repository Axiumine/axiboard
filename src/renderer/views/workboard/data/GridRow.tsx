// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// One record of the grid.
import { memo } from 'react';
import type { ReactElement } from 'react';
import type { Property, TableRecord } from '../../../../../shared/src/workboard/data/model';
import { CellEditor, type EditorProps } from './CellEditor';
import { CellValue } from './CellValue';
import { Ico } from './icons';

export interface RowActions {
  select: (record: TableRecord, property: Property) => void;
  /** A click on the cell that is already chosen, or a double one. */
  edit: (record: TableRecord, property: Property) => void;
  open: (id: string) => void;
}

interface Props {
  record: TableRecord;
  columns: readonly Property[];
  widths: ReadonlyMap<string, number>;
  /** The column that is chosen in this row, or null. */
  chosen: string | null;
  editor: Omit<EditorProps, 'property' | 'value'> | null;
  actions: RowActions;
}

function Cell({ record, property, width, isChosen, editor, actions }: Readonly<{ record: TableRecord; property: Property; width: number | undefined; isChosen: boolean; editor: Props['editor']; actions: RowActions }>): ReactElement {
  const value = record.values[property.id];
  return (
    <div
      className={`wbd-td wbd-t-${property.type}${isChosen ? ' wbd-chosen' : ''}`}
      role="gridcell"
      aria-selected={isChosen}
      style={{ width }}
      data-wbd-cell={isChosen ? 'chosen' : undefined}
      onPointerDown={() => (isChosen ? undefined : actions.select(record, property))}
      onClick={() => {
        if (property.type === 'checkbox') actions.edit(record, property);
      }}
      onDoubleClick={() => {
        if (property.type !== 'checkbox') actions.edit(record, property);
      }}
    >
      {editor ? <CellEditor {...editor} property={property} value={value} /> : <CellValue property={property} value={value} />}
      {property.type === 'title' && !editor && (
        <button type="button" className="wbd-open" tabIndex={-1} onClick={() => actions.open(record.id)}>
          <Ico name="open" size={11} /> Open
        </button>
      )}
    </div>
  );
}

function Row({ record, columns, widths, chosen, editor, actions }: Readonly<Props>): ReactElement {
  return (
    <>
      {columns.map((property) => (
        <Cell key={property.id} record={record} property={property} width={widths.get(property.id)} isChosen={chosen === property.id} editor={chosen === property.id ? editor : null} actions={actions} />
      ))}
    </>
  );
}

export const GridRow = memo(Row);
