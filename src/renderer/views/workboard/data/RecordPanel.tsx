// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// One record opened beside the table: its title and each property, written as in the grid.
import { useState } from 'react';
import type { ReactElement } from 'react';
import type { Property, TableRecord } from '../../../../../shared/src/workboard/data/model';
import { CellEditor } from './CellEditor';
import { CellValue } from './CellValue';
import { make, type Open } from './context';
import { said, setOps, type Commit } from './editing';
import { Ico } from './icons';

interface Props {
  open: Open;
  record: TableRecord;
  onClose: () => void;
}

function Field({ open, record, property }: Readonly<Omit<Props, 'onClose'> & { property: Property }>): ReactElement {
  const [isWriting, setWriting] = useState(false);
  const value = record.values[property.id];
  const canWrite = !open.state.readOnly && property.readOnly !== true;
  const commit = (given: Commit): void => {
    make(open, setOps(record, property, given), 'Changed.');
    setWriting(false);
  };
  const start = (): void => {
    if (!canWrite) return;
    if (property.type === 'checkbox') commit({ value: value !== true });
    else setWriting(true);
  };
  if (isWriting) return <CellEditor property={property} value={value} onCommit={commit} onCancel={() => setWriting(false)} />;
  return (
    <button type="button" className="wbd-value" aria-label={property.name} disabled={!canWrite} onClick={start}>
      {value === undefined && property.type !== 'checkbox' ? <span className="wbd-faint">Empty</span> : <CellValue property={property} value={value} />}
    </button>
  );
}

const linkOf = (value: unknown): string | null => (typeof value === 'string' && /^https?:\/\//i.test(value) ? value : null);

function Properties({ open, record }: Readonly<Omit<Props, 'onClose'>>): ReactElement {
  const { state, host } = open;
  return (
    <div className="wbd-props">
      {state.def.properties
        .filter((property) => property.type !== 'title')
        .map((property) => {
          const link = property.type === 'url' ? linkOf(record.values[property.id]) : null;
          return (
            <div key={`${record.id}-${property.id}`} className="wbd-prop">
              <span>
                <Ico name={property.type} /> {property.name}
              </span>
              <div>
                <Field open={open} record={record} property={property} />
                {link && (
                  <button type="button" className="wbd-tool" aria-label="Open the link" onClick={() => host.openLink(link)}>
                    <Ico name="open" />
                  </button>
                )}
              </div>
            </div>
          );
        })}
    </div>
  );
}

export function RecordPanel({ open, record, onClose }: Readonly<Props>): ReactElement {
  const { state, title } = open;
  const remove = (): void => {
    make(open, [{ op: 'delete', id: record.id, ver: record.ver }], said('deleted', record, title));
    onClose();
  };
  return (
    <aside
      className="wbd-panel"
      aria-label="Record"
      onKeyDown={(event) => {
        if (event.key === 'Escape') onClose();
      }}
    >
      <header>
        <b className="wbd-cut">{state.def.name}</b>
        <button type="button" className="wbd-tool" aria-label="Close" onClick={onClose}>
          <Ico name="x" />
        </button>
      </header>
      <div className="wbd-title">
        <Field key={record.id} open={open} record={record} property={title} />
      </div>
      <Properties open={open} record={record} />
      {record.by !== undefined && <p className="wbd-faint">Added by {record.by}</p>}
      {!state.readOnly && (
        <button type="button" className="wbd-btn" onClick={remove}>
          <Ico name="trash" size={13} /> Delete record
        </button>
      )}
    </aside>
  );
}
