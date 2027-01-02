// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Bringing a CSV file in: where it goes, which column is which property, and a look at the rows, with what does not fit
// marked before anything is written.
import { useMemo, useState } from 'react';
import type { ReactElement } from 'react';
import type { Property } from '../../../../../shared/src/workboard/data/model';
import { importRows } from '../../../../../shared/src/workboard/data/transfer';
import { addOps, matched, newColumns, tableFrom, withChoices, type CsvFile } from './csv-import';
import type { Open } from './context';
import { Dialog } from './Dialog';
import type { TablesHost } from './host';
import { TYPE_NAMES } from './property-menu';

const PREVIEW = 6;
const SEPARATORS: Readonly<Record<string, string>> = { ',': 'comma', ';': 'semicolon', '\t': 'tab' };

interface Props {
  file: CsvFile;
  host: TablesHost;
  projectId: string;
  /** The table that is open, when rows can be added to it. */
  open: Open | null;
  onClose: () => void;
  onMade: (tableId: string) => void;
}

async function importNew({ file, host, projectId, onMade }: Props, columns: readonly Property[]): Promise<string | null> {
  const { def, records } = tableFrom(file, columns);
  const answer = await host.manage(projectId, { do: 'create', def, records });
  if ('error' in answer) return answer.error;
  onMade(answer.id);
  return null;
}

async function importInto(open: Open, file: CsvFile, columns: readonly (Property | null)[]): Promise<string | null> {
  for (const ops of addOps(file, columns, open.state.def.properties)) {
    const error = await open.model.change(ops, 'Rows imported.');
    if (error) return error;
  }
  return null;
}

function useImport(props: Readonly<Props>) {
  const { file, open } = props;
  const properties = useMemo(() => open?.state.def.properties ?? [], [open]);
  const [isNew, setNew] = useState(open === null);
  const [targets, setTargets] = useState(() => matched(file, properties));
  const fresh = useMemo(() => newColumns(file), [file]);
  const columns = useMemo(
    () =>
      isNew
        ? fresh
        : withChoices(
            file,
            targets.map((id) => properties.find((property) => property.id === id) ?? null),
          ),
    [isNew, fresh, file, targets, properties],
  );
  const { problems } = useMemo(() => importRows(columns, file.rows), [columns, file]);
  return { properties, isNew, setNew, targets, setTargets, columns, problems };
}

interface PreviewProps extends Pick<ReturnType<typeof useImport>, 'properties' | 'isNew' | 'targets' | 'setTargets' | 'columns' | 'problems'> {
  file: CsvFile;
}

function Heading({ at, name, ...props }: Readonly<PreviewProps & { at: number; name: string }>): ReactElement {
  const { properties, isNew, targets, setTargets, columns } = props;
  if (isNew) {
    return (
      <th>
        {name}
        <span className="wbd-faint">{TYPE_NAMES[columns[at]?.type ?? ''] ?? ''}</span>
      </th>
    );
  }
  return (
    <th>
      {name}
      <select className="wbd-input" aria-label={`Property of ${name}`} value={targets[at] ?? ''} onChange={(event) => setTargets(targets.map((id, i) => (i === at ? event.target.value || null : id)))}>
        <option value="">Leave out</option>
        {properties.map((property) => (
          <option key={property.id} value={property.id}>
            {property.name}
          </option>
        ))}
      </select>
    </th>
  );
}

function Preview(props: Readonly<PreviewProps>): ReactElement {
  const { file, problems } = props;
  const bad = new Set(problems.map(({ row, column }) => `${row}:${column}`));
  return (
    <div className="wbd-preview">
      <table>
        <thead>
          <tr>
            {file.header.map((name, at) => (
              <Heading key={at} {...props} at={at} name={name} />
            ))}
          </tr>
        </thead>
        <tbody>
          {file.rows.slice(0, PREVIEW).map((row, line) => (
            <tr key={line}>
              {file.header.map((_, at) => (
                <td key={at} className={bad.has(`${line}:${at}`) ? 'wbd-bad' : undefined}>
                  {row[at]}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function Footer({ count, isBusy, onClose, onImport }: Readonly<{ count: number; isBusy: boolean; onClose: () => void; onImport: () => void }>): ReactElement {
  return (
    <div className="wbd-actions">
      <button type="button" className="wbd-btn" onClick={onClose}>
        Cancel
      </button>
      <button type="button" className="wbd-btn wbd-primary" disabled={isBusy || count === 0} onClick={onImport}>
        Import {count} {count === 1 ? 'row' : 'rows'}
      </button>
    </div>
  );
}

export function CsvDialog(props: Readonly<Props>): ReactElement {
  const { file, open, onClose } = props;
  const imported = useImport(props);
  const { isNew, setNew, columns, problems } = imported;
  const [isBusy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const run = (): void => {
    setBusy(true);
    const work = isNew || !open ? importNew(props, columns as Property[]) : importInto(open, file, columns);
    void work.then((wrong) => {
      if (wrong === null) onClose();
      else setError(wrong);
      setBusy(false);
    });
  };
  return (
    <Dialog title="Import CSV" onClose={onClose}>
      <p>
        <b>{file.name}</b> · {file.rows.length} rows · {SEPARATORS[file.separator]} separated
      </p>
      {open && (
        <div className="wbd-choices">
          <label>
            <input type="radio" checked={!isNew} onChange={() => setNew(false)} /> Add to “{open.state.def.name}”
          </label>
          <label>
            <input type="radio" checked={isNew} onChange={() => setNew(true)} /> New table
          </label>
        </div>
      )}
      <Preview file={file} {...imported} />
      {problems[0] && (
        <p className="wbd-error">
          {problems.length} {problems.length === 1 ? 'value does' : 'values do'} not fit and will be left empty. {problems[0].why}.
        </p>
      )}
      {error && (
        <p className="wbd-error" role="alert">
          {error}
        </p>
      )}
      <Footer count={file.rows.length} isBusy={isBusy} onClose={onClose} onImport={run} />
    </Dialog>
  );
}
