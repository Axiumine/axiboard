// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// One table open: its name, the bar of its views, what the view shows, and the record opened beside it.
import { useCallback, useRef, useState } from 'react';
import type { ReactElement } from 'react';
import { titleOf } from '../../../../../shared/src/workboard/data/schema';
import { BoardView } from './BoardView';
import { Chips } from './Chips';
import type { Open } from './context';
import { CsvDialog } from './CsvDialog';
import { readCsv, type CsvFile } from './csv-import';
import { GridView } from './GridView';
import { HistoryDialog } from './HistoryDialog';
import type { TablesHost } from './host';
import { Ico } from './icons';
import { ListView } from './ListView';
import { NameDialog } from './NameDialog';
import { RecordPanel } from './RecordPanel';
import { Toolbar } from './Toolbar';
import { useRecords } from './use-records';
import { useTable } from './use-tables';
import { useView } from './use-view';

interface Props {
  host: TablesHost;
  projectId: string;
  tableId: string;
  onGo: (tableId: string | null) => void;
}

function useCsvFile(warn: (message: string) => void) {
  const input = useRef<HTMLInputElement>(null);
  const [csv, setCsv] = useState<CsvFile | null>(null);
  const read = async (file: File | undefined): Promise<void> => {
    if (!file) return;
    const found = readCsv(file.name, await file.text());
    if (found) setCsv(found);
    else warn('This file has no rows.');
  };
  const field = (
    <input
      ref={input}
      type="file"
      accept=".csv,.tsv,.txt,text/csv"
      hidden
      onChange={(event) => {
        void read(event.target.files?.[0]);
        event.target.value = '';
      }}
    />
  );
  return { csv, setCsv, field, choose: () => input.current?.click() };
}

function Notices({ open, warning, onDismiss }: Readonly<{ open: Open; warning: string | null; onDismiss: () => void }>): ReactElement {
  const { state, model, host } = open;
  return (
    <>
      {state.notice !== null && <p className="wbd-note">{state.notice}</p>}
      {warning !== null && (
        <div className="wbd-banner wbd-error" role="alert">
          <span>{warning}</span>
          <button type="button" className="wbd-tool" aria-label="Dismiss" onClick={onDismiss}>
            <Ico name="x" />
          </button>
        </div>
      )}
      {state.said !== null && state.canUndo && model.id.startsWith('axiboard:') && (
        <div className="wbd-banner" role="status">
          <span>
            Changed in {state.def.name}: {state.said}
          </span>
          <button type="button" className="wbd-btn" onClick={() => void model.undo()}>
            Undo
          </button>
          {host.openPlan && (
            <button type="button" className="wbd-btn" onClick={host.openPlan}>
              Open the Plan tab
            </button>
          )}
        </div>
      )}
    </>
  );
}

function Head({ open, shown, onNew }: Readonly<{ open: Open; shown: number; onNew: () => void }>): ReactElement {
  const { state } = open;
  return (
    <div className="wbd-titles">
      <h2>{state.def.name}</h2>
      <span className="wbd-faint">
        {shown} of {state.records.size} records
      </span>
      {state.readOnly ? (
        <span className="wbd-tag wbd-c-gray">
          <Ico name="lock" size={11} /> Read only
        </span>
      ) : (
        <button type="button" className="wbd-btn wbd-primary wbd-push" onClick={onNew}>
          <Ico name="plus" size={12} /> New
        </button>
      )}
    </div>
  );
}

interface BodyProps {
  open: Open;
  records: ReturnType<typeof useView>['records'];
  lines: ReturnType<typeof useView>['lines'];
  onOpen: (id: string) => void;
  onNew: (values?: Record<string, unknown>) => void;
}

function ViewBody({ open, records, lines, onOpen, onNew }: Readonly<BodyProps>): ReactElement {
  const add = (): void => onNew();
  const { type, name } = open.view;
  if (type === 'table') return <GridView open={open} lines={lines} onOpen={onOpen} onNew={add} />;
  if (type === 'board') return <BoardView open={open} records={records} onOpen={onOpen} onNew={onNew} />;
  if (type === 'list') return <ListView open={open} lines={lines} onOpen={onOpen} onNew={add} />;
  return <p className="wbd-note">The view “{name}” is of a newer version of Axiboard.</p>;
}

/** What the parts of the table have, once it is read. */
function openOf(found: Omit<Open, 'state' | 'title'> & { state: Open['state'] | null }): Open | null {
  const { state } = found;
  const title = state && titleOf(state.def.properties);
  return state && title ? { ...found, state, title } : null;
}

const Loading = ({ error }: Readonly<{ error: string | null }>): ReactElement => <div className="wbd-main">{error === null ? <p className="wbd-note">Loading the table…</p> : <p className="wbd-note wbd-error">{error}</p>}</div>;

export function TableScreen({ host, projectId, tableId, onGo }: Readonly<Props>): ReactElement {
  const { model, state, error } = useTable(host, projectId, tableId);
  const [warning, setWarning] = useState<string | null>(null);
  const [isHistory, setHistory] = useState(false);
  const warn = useCallback((message: string) => setWarning(message), []);
  const { view, setView, setViewId, search, setSearch, records, lines } = useView(model, state, warn);
  const csv = useCsvFile(warn);
  const open = openOf({ host, model, state, view, warn, setView });
  const opened = useRecords(open);
  if (!open) return <Loading error={error} />;
  const onNew = (): void => opened.start();
  return (
    <>
      <div className="wbd-main">
        <Head open={open} shown={records.length} onNew={onNew} />
        <Toolbar open={open} projectId={projectId} search={search} onSearch={setSearch} onView={setViewId} actions={{ importCsv: csv.choose, history: () => setHistory(true), go: onGo }} />
        <Chips open={open} />
        <Notices open={open} warning={warning} onDismiss={() => setWarning(null)} />
        <ViewBody open={open} records={records} lines={lines} onOpen={opened.setOpened} onNew={opened.start} />
      </div>
      {opened.record && <RecordPanel open={open} record={opened.record} onClose={() => opened.setOpened(null)} />}
      {csv.field}
      {csv.csv && <CsvDialog file={csv.csv} host={host} projectId={projectId} open={tableId.startsWith('axiboard:') ? null : open} onClose={() => csv.setCsv(null)} onMade={onGo} />}
      {isHistory && <HistoryDialog open={open} projectId={projectId} onClose={() => setHistory(false)} />}
      {opened.naming && <NameDialog title="New item" action="Add" onClose={() => opened.setNaming(null)} onName={opened.name} />}
    </>
  );
}
