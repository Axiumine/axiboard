// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The menu of a table: its name and its view's, a copy, in and out as a file, what was deleted, and deleting it.
import { useState } from 'react';
import type { ReactElement } from 'react';
import type { ManageTablesRequest } from '../../../../common/ipc/workboard-tables-api';
import { messageOf } from '../../../../common/unknown-values';
import { isOwn, make, type Open } from './context';
import { Menu, MenuItem } from './Menu';

export interface TableMenuActions {
  importCsv: () => void;
  history: () => void;
  /** Goes to another table, or to none in particular. */
  go: (tableId: string | null) => void;
}

interface Props extends TableMenuActions {
  open: Open;
  projectId: string;
  anchor: Element;
  onClose: () => void;
}

function run({ open, projectId, go }: Props, request: ManageTablesRequest): void {
  void open.host.manage(projectId, request).then(
    (answer) => {
      if ('error' in answer) open.warn(answer.error);
      else if (answer.file) open.host.save(answer.file.name, answer.file.text);
      else go(request.do === 'remove' ? null : answer.id);
    },
    (cause: unknown) => open.warn(messageOf(cause)),
  );
}

function Rename({ label, value, onRename }: Readonly<{ label: string; value: string; onRename: (name: string) => void }>): ReactElement {
  const [name, setName] = useState(value);
  const write = (): void => {
    if (name.trim() && name.trim() !== value) onRename(name.trim());
  };
  return (
    <label className="wbd-field">
      {label}
      <input className="wbd-input" value={name} onChange={(event) => setName(event.target.value)} onBlur={write} onKeyDown={(event) => (event.key === 'Enter' ? write() : undefined)} />
    </label>
  );
}

export function TableMenu(props: Readonly<Props>): ReactElement {
  const { open, anchor, onClose, importCsv, history } = props;
  const { model, view, state } = open;
  const [isAsking, setAsking] = useState(false);
  const then = (action: () => void) => (): void => {
    onClose();
    action();
  };
  return (
    <Menu anchor={anchor} label="Table menu" onClose={onClose}>
      <Rename label="Table" value={state.def.name} onRename={(name) => make(open, [{ op: 'rename', name }])} />
      <Rename label="View" value={view.name} onRename={(name) => open.setView({ name })} />
      {state.def.views.length > 1 && <MenuItem onClick={then(() => make(open, [{ op: 'delete_view', id: view.id }]))}>Delete this view</MenuItem>}
      <MenuItem onClick={then(importCsv)}>Import CSV…</MenuItem>
      <MenuItem onClick={then(() => run(props, { do: 'export', tableId: model.id, format: 'csv' }))}>Export as CSV</MenuItem>
      <MenuItem onClick={then(() => run(props, { do: 'export', tableId: model.id, format: 'json' }))}>Export as a table file</MenuItem>
      <MenuItem onClick={then(() => run(props, { do: 'duplicate', tableId: model.id }))}>Duplicate the table</MenuItem>
      <MenuItem onClick={then(history)}>Recently deleted and changes…</MenuItem>
      {!isAsking && isOwn(open) && (
        <MenuItem isDanger onClick={() => setAsking(true)}>
          Delete the table…
        </MenuItem>
      )}
      {isAsking && (
        <MenuItem isDanger onClick={then(() => run(props, { do: 'remove', tableId: model.id }))}>
          Yes, delete “{state.def.name}” (kept 30 days)
        </MenuItem>
      )}
    </Menu>
  );
}
