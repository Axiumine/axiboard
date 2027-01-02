// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The tables of a project: the list at the left and the table that is open. It fills its container, and asks everything
// of its host.
import { useRef, useState } from 'react';
import type { ReactElement } from 'react';
import type { ManageTablesRequest } from '../../../../common/ipc/workboard-tables-api';
import { messageOf } from '../../../../common/unknown-values';
import { CsvDialog } from './CsvDialog';
import { readCsv, type CsvFile } from './csv-import';
import type { TablesHost } from './host';
import { Sidebar } from './Sidebar';
import { TableScreen } from './TableScreen';
import { useTableList } from './use-tables';

interface Props {
  host: TablesHost;
  projectId: string;
  /** The table to open first, when something led here. */
  initial?: string | undefined;
}

/** Which table is shown, and what was asked of the list of them. */
function useChosen({ host, projectId, initial }: Readonly<Props>) {
  const { list, error, reload } = useTableList(host, projectId);
  const [picked, setPicked] = useState<string | null>(initial ?? null);
  const [failed, setFailed] = useState<string | null>(null);
  const all = list ? [...list.tables, ...list.sources] : [];
  const chosen = all.some(({ id }) => id === picked) ? picked : (all[0]?.id ?? null);
  const manage = (request: ManageTablesRequest): void => {
    void host.manage(projectId, request).then(
      (answer) => {
        if ('error' in answer) setFailed(answer.error);
        else setPicked(answer.id);
        reload();
      },
      (cause: unknown) => setFailed(messageOf(cause)),
    );
  };
  return { list, error, chosen, setPicked, failed, setFailed, manage };
}

/** A file chosen to bring in: a table file goes in as it is, a CSV is looked at first. */
function useImportFile(manage: (request: ManageTablesRequest) => void, fail: (message: string) => void) {
  const input = useRef<HTMLInputElement>(null);
  const [csv, setCsv] = useState<CsvFile | null>(null);
  const bring = async (file: File): Promise<void> => {
    const text = await file.text();
    if (file.name.toLowerCase().endsWith('.json')) {
      manage({ do: 'import', text });
      return;
    }
    const found = readCsv(file.name, text);
    if (found) setCsv(found);
    else fail('This file has no rows.');
  };
  const field = (
    <input
      ref={input}
      type="file"
      accept=".csv,.tsv,.txt,.json"
      hidden
      onChange={(event) => {
        const [file] = event.target.files ?? [];
        if (file) void bring(file);
        event.target.value = '';
      }}
    />
  );
  return { csv, setCsv, field, choose: () => input.current?.click() };
}

export function Tables(props: Readonly<Props>): ReactElement {
  const { host, projectId } = props;
  const { list, error, chosen, setPicked, failed, setFailed, manage } = useChosen(props);
  const file = useImportFile(manage, setFailed);
  if (!list) return <div className="wbd-root">{error === null ? <p className="wbd-note">Loading the tables…</p> : <p className="wbd-note wbd-error">{error}</p>}</div>;
  return (
    <div className="wbd-root">
      <Sidebar list={list} chosen={chosen} onChoose={setPicked} onCreate={(name) => manage({ do: 'create', name })} onRestore={(tableId) => manage({ do: 'restore', tableId })} onImport={file.choose} />
      {chosen === null ? <div className="wbd-main" /> : <TableScreen key={chosen} host={host} projectId={projectId} tableId={chosen} onGo={setPicked} />}
      {file.field}
      {failed !== null && (
        <button type="button" className="wbd-banner wbd-error wbd-float" role="alert" onClick={() => setFailed(null)}>
          {failed}
        </button>
      )}
      {file.csv && <CsvDialog file={file.csv} host={host} projectId={projectId} open={null} onClose={() => file.setCsv(null)} onMade={setPicked} />}
    </div>
  );
}
