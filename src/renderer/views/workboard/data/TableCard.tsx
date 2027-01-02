// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The small view of a table for a widget on a board: its views to switch between and the first records of the one shown.
// To write in it, it is opened in full.
import { useEffect, type ReactElement } from 'react';
import { columnsOf, titleOf } from '../../../../../shared/src/workboard/data/schema';
import type { Property, TableRecord } from '../../../../../shared/src/workboard/data/model';
import { groupRecords } from '../../../../../shared/src/workboard/data/group';
import { boardProperty } from './BoardView';
import { CellValue } from './CellValue';
import type { TablesHost } from './host';
import { Ico } from './icons';
import { useTable } from './use-tables';
import { useView } from './use-view';

const ROWS = 30;
const CARDS = 6;
const COLUMNS = 4;

interface Props {
  host: TablesHost;
  projectId: string;
  data: { table: string; view?: string | undefined };
  /** Opens the table in full. */
  onOpen: () => void;
  /** Keeps the view chosen on the widget. */
  onView?: ((view: string) => void) | undefined;
}

const nameOf = (record: TableRecord, title: Property): string => (record.values[title.id] as string | undefined) ?? 'Untitled';

function Rows({ columns, records }: Readonly<{ columns: readonly Property[]; records: readonly TableRecord[] }>): ReactElement {
  return (
    <table className="wbd-mini">
      <thead>
        <tr>
          {columns.map((property) => (
            <th key={property.id}>{property.name}</th>
          ))}
        </tr>
      </thead>
      <tbody>
        {records.slice(0, ROWS).map((record) => (
          <tr key={record.id}>
            {columns.map((property) => (
              <td key={property.id}>
                <CellValue property={property} value={record.values[property.id]} />
              </td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function Board({ property, title, records }: Readonly<{ property: Property; title: Property; records: readonly TableRecord[] }>): ReactElement {
  return (
    <div className="wbd-mini-board">
      {groupRecords(property, records).map((group) => (
        <section key={group.key}>
          <h5>
            {group.name} <em>{group.records.length}</em>
          </h5>
          {group.records.slice(0, CARDS).map((record) => (
            <p key={record.id}>{nameOf(record, title)}</p>
          ))}
        </section>
      ))}
    </div>
  );
}

export function TableCard({ host, projectId, data, onOpen, onView }: Readonly<Props>): ReactElement {
  const { model, state, error } = useTable(host, projectId, data.table);
  const { view, setViewId, records } = useView(model, state, () => {}, data.view);
  // The widget's own view comes first again when it changes, as when a choice is undone.
  useEffect(() => setViewId(null), [data.view, setViewId]);
  const title = state && titleOf(state.def.properties);
  if (!state || !title) return <div className="wbd-card-root">{error === null ? <p className="wbd-note">Loading…</p> : <p className="wbd-note wbd-error">{error}</p>}</div>;
  const group = boardProperty({ state, view });
  const columns = columnsOf(state.def.properties, view);
  return (
    <div className="wbd-card-root">
      <div className="wbd-views">
        {state.def.views.map((one) => (
          <button
            key={one.id}
            type="button"
            className={one.id === view.id ? 'wbd-on' : undefined}
            onClick={() => {
              setViewId(one.id);
              onView?.(one.id);
            }}
          >
            {one.name}
          </button>
        ))}
        <button type="button" className="wbd-push" onClick={onOpen}>
          <Ico name="open" size={12} /> Open full
        </button>
      </div>
      <div className="wbd-card-body">{view.type === 'board' && group ? <Board property={group} title={title} records={records} /> : <Rows columns={view.type === 'list' ? columns.slice(0, 2) : columns.slice(0, COLUMNS)} records={records} />}</div>
    </div>
  );
}
