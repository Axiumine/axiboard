// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The tables of the project and what of Axiboard reads as one, at the left.
import { useState } from 'react';
import type { ReactElement } from 'react';
import type { TableList, TableSummary } from '../../../../../shared/src/workboard/data/answers';
import { Ico } from './icons';
import { NameDialog } from './NameDialog';

interface Props {
  list: TableList;
  chosen: string | null;
  onChoose: (id: string) => void;
  onCreate: (name: string) => void;
  onRestore: (id: string) => void;
  onImport: () => void;
}

const ICONS: Readonly<Record<string, string>> = { 'axiboard:plan': 'checkbox', 'axiboard:todos': 'list', 'axiboard:schedules': 'date', 'axiboard:sessions': 'board', 'axiboard:pulls': 'url', 'axiboard:jobs': 'status' };

function Entry({ table, chosen, onChoose }: Readonly<{ table: TableSummary; chosen: string | null; onChoose: (id: string) => void }>): ReactElement {
  return (
    <button type="button" className={chosen === table.id ? 'wbd-on' : undefined} aria-current={chosen === table.id} onClick={() => onChoose(table.id)}>
      <Ico name={ICONS[table.id] ?? 'table'} />
      <span className="wbd-cut">{table.name}</span>
      {table.readOnly ? <Ico name="lock" size={11} /> : table.count !== null && <em>{table.count}</em>}
    </button>
  );
}

export function Sidebar({ list, chosen, onChoose, onCreate, onRestore, onImport }: Readonly<Props>): ReactElement {
  const [isNaming, setNaming] = useState(false);
  return (
    <nav className="wbd-index" aria-label="Tables">
      <h3>
        Tables
        <button type="button" className="wbd-tool" aria-label="Import a file" title="Import CSV or a table file" onClick={onImport}>
          <Ico name="file" />
        </button>
        <button type="button" className="wbd-tool" aria-label="New table" onClick={() => setNaming(true)}>
          <Ico name="plus" />
        </button>
      </h3>
      {list.tables.map((table) => (
        <Entry key={table.id} table={table} chosen={chosen} onChoose={onChoose} />
      ))}
      <h3>From Axiboard</h3>
      {list.sources.map((table) => (
        <Entry key={table.id} table={table} chosen={chosen} onChoose={onChoose} />
      ))}
      {list.removed.length > 0 && (
        <details>
          <summary>Recently deleted</summary>
          {list.removed.map((table) => (
            <button key={table.id} type="button" title="Restore" onClick={() => onRestore(table.id)}>
              <Ico name="undo" />
              <span className="wbd-cut">{table.name}</span>
            </button>
          ))}
        </details>
      )}
      {isNaming && <NameDialog title="New table" action="Create" onClose={() => setNaming(false)} onName={onCreate} />}
    </nav>
  );
}
