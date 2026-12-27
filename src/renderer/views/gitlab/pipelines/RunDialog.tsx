// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// "Run pipeline": the branch or tag to run on, picked among the ones GitLab lists or typed, and the variables to run
// it with, each a variable or a file; the ones the CI file declares for the ref are offered.
import { useCallback, useEffect, useRef, useState } from 'react';
import type { Dispatch, ReactElement, SetStateAction } from 'react';
import { ConfirmDialog } from '../../actions/run/ConfirmDialog';
import { PICONS } from './parts';
import type { PipelinesStore } from './store';
import type { RunForm } from './types';

interface Row {
  key: string;
  value: string;
  type: 'env_var' | 'file';
  options: string[];
  description: string;
}

const SEARCH_AFTER_MS = 250;

const rowOf = (key = '', value = '', options: string[] = [], description = ''): Row => ({ key, value, type: 'env_var', options, description });

/** The variables the CI file declares, as rows: what the user already typed for a name is kept. */
function offered(declared: RunForm['variables'], typed: Row[]): Row[] {
  const known = new Map(typed.map((row) => [row.key, row]));
  const declaredRows = declared.map((d) => ({ ...rowOf(d.key, known.get(d.key)?.value ?? d.value, d.options, d.description), type: known.get(d.key)?.type ?? 'env_var' }));
  return [...declaredRows, ...typed.filter((row) => row.key && !declared.some((d) => d.key === row.key))];
}

function VariableRow({ row, onChange, onRemove }: Readonly<{ row: Row; onChange: (next: Row) => void; onRemove: () => void }>): ReactElement {
  return (
    <div className="act-field act-variable-row" data-variable={row.key} style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center' }}>
      <input type="text" className="gg-dialog-input" placeholder="Name" aria-label="Variable name" value={row.key} spellCheck={false} onChange={(e) => onChange({ ...row, key: e.target.value })} />
      {row.options.length ? (
        <select className="ws-select" aria-label={`Value of ${row.key}`} value={row.value} onChange={(e) => onChange({ ...row, value: e.target.value })}>
          {row.options.map((option) => (
            <option key={option} value={option}>
              {option}
            </option>
          ))}
        </select>
      ) : (
        <input type="text" className="gg-dialog-input" placeholder="Value" aria-label={`Value of ${row.key || 'the variable'}`} value={row.value} spellCheck={false} onChange={(e) => onChange({ ...row, value: e.target.value })} />
      )}
      <select className="ws-select" aria-label={`Type of ${row.key || 'the variable'}`} value={row.type} onChange={(e) => onChange({ ...row, type: e.target.value === 'file' ? 'file' : 'env_var' })}>
        <option value="env_var">Variable</option>
        <option value="file">File</option>
      </select>
      <button type="button" className="ws-btn ws-btn--sm ws-btn--icon" data-act="remove-variable" title="Remove" aria-label="Remove the variable" onClick={onRemove}>
        {PICONS.x(12)}
      </button>
      {row.description ? <div className="act-subtle">{row.description}</div> : null}
    </div>
  );
}

interface RunRead {
  ref: string;
  setRef: Dispatch<SetStateAction<string>>;
  refs: string[];
  rows: Row[];
  setRows: (rows: Row[]) => void;
  /** Why GitLab could not be read, or nothing. */
  note: string;
  read: (query: string, forRef?: string) => Promise<void>;
}

/** What GitLab says for the dialog: the refs to pick from and the variables offered for one. */
function useRunRead(store: PipelinesStore): RunRead {
  const [ref, setRef] = useState('');
  const [refs, setRefs] = useState<string[]>([]);
  const [rows, setRows] = useState<Row[]>([]);
  const [note, setNote] = useState('');
  const rowsNow = useRef(rows);
  rowsNow.current = rows;
  const read = useCallback(
    async (query: string, forRef?: string): Promise<void> => {
      const form = await store.runForm(query, forRef);
      if (!form.ok) {
        setNote(form.error ?? 'GitLab could not be read.');
        return;
      }
      setNote('');
      setRefs([...new Set([...form.branches, ...form.tags])]);
      if (forRef !== undefined || !rowsNow.current.length)
        setRows(
          offered(
            form.variables,
            rowsNow.current.filter((row) => row.key),
          ),
        );
      if (forRef === undefined) setRef((was) => was || form.ref);
    },
    [store],
  );
  return { ref, setRef, refs, rows, setRows, note, read };
}

/** The ref as typed: the refs that match are read once the typing pauses. Returns what takes the text. */
function useRefSearch({ read, setRef }: Pick<RunRead, 'read' | 'setRef'>): (text: string) => void {
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => {
    void read('');
    return () => {
      if (timer.current) clearTimeout(timer.current);
    };
  }, [read]);

  const typeRef = (text: string): void => {
    setRef(text);
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      void read(text);
    }, SEARCH_AFTER_MS);
  };
  return typeRef;
}

interface RefFieldProps {
  value: string;
  refs: readonly string[];
  onType: (text: string) => void;
  /** The field is left with a ref in it. */
  onLeave: (ref: string) => void;
}

function RefField({ value, refs, onType, onLeave }: Readonly<RefFieldProps>): ReactElement {
  return (
    <div className="act-field">
      <label htmlFor="gitlab-run-ref">Branch or tag</label>
      <input
        id="gitlab-run-ref"
        type="text"
        className="gg-dialog-input"
        list="gitlab-run-refs"
        autoComplete="off"
        spellCheck={false}
        value={value}
        onChange={(e) => onType(e.target.value)}
        onBlur={() => {
          if (value.trim()) onLeave(value.trim());
        }}
      />
      <datalist id="gitlab-run-refs">
        {refs.map((name) => (
          <option key={name} value={name} />
        ))}
      </datalist>
    </div>
  );
}

export function RunDialog({ store }: Readonly<{ store: PipelinesStore }>): ReactElement {
  const { ref, setRef, refs, rows, setRows, note, read } = useRunRead(store);
  const typeRef = useRefSearch({ read, setRef });
  const submit = async (): Promise<void> => {
    if (!ref.trim()) throw new Error('Pick the branch or the tag to run on.');
    const variables = rows.filter((row) => row.key.trim()).map((row) => ({ key: row.key.trim(), value: row.value, variableType: row.type }));
    const answer = await store.edit({ kind: 'run', ref: ref.trim(), variables });
    if (!answer.ok) throw new Error(answer.error ?? 'GitLab did not run the pipeline.');
    store.openDialog(null);
    if (answer.pipelineId) store.go({ kind: 'pipeline', id: answer.pipelineId });
  };
  const change = (at: number, next: Row): void => setRows(rows.map((row, i) => (i === at ? next : row)));

  return (
    <ConfirmDialog title="Run pipeline" primaryLabel="Run pipeline" focusSelector="#gitlab-run-ref" onSubmit={submit} onCancel={() => store.openDialog(null)}>
      <div className="act-form">
        <RefField
          value={ref}
          refs={refs}
          onType={typeRef}
          onLeave={(left) => {
            void read('', left);
          }}
        />
        {note ? (
          <div className="act-subtle" data-run-note="">
            {note}
          </div>
        ) : null}
        <div className="act-section-head">
          <h3>Variables</h3>
          <span className="act-subtle">Used for this pipeline only.</span>
        </div>
        {rows.map((row, i) => (
          <VariableRow key={i} row={row} onChange={(next) => change(i, next)} onRemove={() => setRows(rows.filter((_, at) => at !== i))} />
        ))}
        <button type="button" className="act-link" data-act="add-variable" onClick={() => setRows([...rows, rowOf()])}>
          Add a variable
        </button>
      </div>
    </ConfirmDialog>
  );
}
