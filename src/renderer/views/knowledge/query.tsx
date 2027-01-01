// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Node Knowledge tab's Query view (legacy renderKnowledgeQuery, knQueryResultHtml in
// project-knowledge-analysis.js): query_graph, Cypher over the graph or over the "missed" graph of
// coverage gaps, with examples and saved queries.
//
// The query box is the app's editor when the page has one (the app's createEditableViewer, made once
// in a slot React never fills), else a textarea. It is made when the page is drawn, never again by
// a React update.
import { memo, useLayoutEffect, useRef, useState } from 'react';
import type { ChangeEvent, RefObject } from 'react';
import * as KnowledgeModel from '../../../../shared/src/knowledge-model';
import type { QueryTable } from '../../../../shared/src/knowledge-model';
import { queriesWith } from '../../../../shared/src/knowledge-ask';
import { editorGlobal } from '../../editor/factories';
import type { EditorApi } from '../../app/page-vendors';
import { present } from '../../../common/present';
import { maybe } from '../../../common/maybe';
import type { KnSavedQuery } from '../../../common/ipc/knowledge-api';
import { KnIcon } from './components';
import { knErrorText, useFullRedraw, useOnceAfterDraw, useRepaint, useWhileDrawn, viewConnected } from './explore-common';
import { knLoadOverview } from './overview';
import type { KnOverviewData } from './overview';
import type { KnowledgeViewProps } from './registry';
import { knCall, knFolderStatus, knNumber, knToastError, knViewData } from './state';
import type { KnProject, KnTabState } from './state';

/** The Query view's data of a folder (legacy knQueryState). */
export interface QueryView {
  init?: boolean;
  text: string;
  graph: string;
  result: QueryTable | null;
  loading: boolean;
  error: unknown;
  saving: boolean;
  picked?: string | null;
  [key: string]: unknown;
}

export function knQueryState(s: KnTabState, folder: string): QueryView {
  const d = knViewData(s, 'query', folder);
  if (!d.init) Object.assign(d, { init: true, text: present(KnowledgeModel.CYPHER_EXAMPLES[0], 'first example').query, graph: 'code', result: null, loading: false, error: null, saving: false });
  return d;
}

export async function knRunQuery(project: KnProject, folder: string, d: QueryView, { more = false }: { more?: boolean } = {}): Promise<void> {
  const query = d.text.trim();
  if (!query) return;
  d.loading = true;
  d.error = null;
  const offset = more && d.result ? d.result.rows.length : 0;
  const r = await knCall('knowledgeQuery', project.id, folder, 'query_graph', { query, graph: d.graph, max_rows: 200, offset });
  d.loading = false;
  const failed = maybe(r)?.error;
  if (failed) {
    d.error = failed;
    return;
  }
  const page = KnowledgeModel.queryTable(r);
  d.result = more && d.result ? { ...page, rows: d.result.rows.concat(page.rows) } : page;
}

type EditableViewerFn = EditorApi['createEditableViewer'];
type KnEditor = ReturnType<EditableViewerFn>;

interface QueryApi {
  paint: (() => void) | null;
}

/** The query box's editor: made when the page is on screen, destroyed with it (a view left alone keeps its listeners on window). */
function useQueryEditor(slot: RefObject<HTMLDivElement | null>, editor: RefObject<KnEditor | null>, d: QueryView, make: EditableViewerFn | null): void {
  useWhileDrawn(() => {
    const host = slot.current;
    if (!host || !make) return undefined;
    // A query box: the editor without its status bar.
    editor.current = make(host, d.text, 'query.cypher', {
      wrap: true,
      statusBar: false,
      onChange: () => {
        d.text = present(editor.current, 'query editor').state.doc.toString();
      },
    });
    return () => {
      editor.current?.destroy();
      editor.current = null;
    };
  });
}

/** The answer of a query as a table. */
function ResultTable({ r }: Readonly<{ r: QueryTable }>) {
  return (
    <div className="kn-table-wrap kn-table-wrap--query">
      <table className="kn-table">
        <thead>
          <tr>
            {r.columns.map((c, i) => (
              <th key={i}>{c}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {r.rows.map((row, i) => (
            <tr key={i}>
              {row.map((v, j) => (
                <td title={KnowledgeModel.cellText(v)} key={j}>
                  {KnowledgeModel.cellText(v)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** The rows of the answer (legacy knQueryResultHtml, and its More button). */
export function QueryResults({ d, api, run }: Readonly<{ d: QueryView; api: QueryApi; run: (opts?: { more?: boolean }) => Promise<void> }>) {
  const repaint = useRepaint();
  useLayoutEffect(() => {
    api.paint = repaint;
    return () => {
      api.paint = null;
    };
  }, [api, repaint]);
  if (d.error) return <div className="kn-notice-error">{knErrorText(d.error)}</div>;
  if (d.loading && !d.result) return <div className="kn-loading">Running…</div>;
  const r = d.result;
  if (!r) return <div className="kn-empty">Ask the graph in Cypher (read-only: MATCH, WHERE, WITH, RETURN, ORDER BY, aggregates). Run with ⌘↵.</div>;
  if (!r.rows.length) return <div className="kn-empty">No rows.</div>;
  return (
    <>
      <div className="kn-results-meta">{`${knNumber(r.rows.length)} of ${knNumber(r.total)} row${r.total === 1 ? '' : 's'}${r.truncated ? ' · cut short' : ''}`}</div>
      <ResultTable r={r} />
      {r.hasMore ? (
        <button
          type="button"
          className="ws-ghost ws-ghost--sm kn-more"
          data-kn-act="more"
          onClick={() => {
            void run({ more: true });
          }}
        >
          More
        </button>
      ) : null}
    </>
  );
}

/** What the page's parts work on. */
interface QueryPage {
  project: KnProject;
  folder: string;
  d: QueryView;
  state: KnTabState;
  saved: KnSavedQuery[];
  hostRef: KnowledgeViewProps['hostRef'];
  full: (sync?: boolean) => void;
}

/** The example or the saved query a value of the list names ('e2', 's0'), or null for its title. */
function pickedQuery(value: string, saved: KnSavedQuery[]) {
  if (value.startsWith('e')) return KnowledgeModel.CYPHER_EXAMPLES[Number(value.slice(1))];
  return value.startsWith('s') ? saved[Number(value.slice(1))] : null;
}

/** Keep the query under the name typed (the start of its text without one), over one of that name. */
async function saveQuery({ project, d, state: s, saved, hostRef, full }: QueryPage): Promise<void> {
  const name = hostRef.current?.querySelector<HTMLInputElement>('[data-kn-field="save-name"]')?.value || '';
  const next = queriesWith(saved, name, d.text);
  const r = await knCall('setKnowledgeSettings', project.id, { savedQueries: next });
  if (knToastError(r)) return;
  if (s.status) s.status.settings = r.settings;
  d.saving = false;
  full();
}

/** Forget the saved query picked in the list. */
async function forgetQuery({ project, d, state: s, saved, full }: QueryPage): Promise<void> {
  if (!d.picked || !d.picked.startsWith('s')) return;
  const next = saved.filter((_q, i) => `s${i}` !== d.picked);
  const r = await knCall('setKnowledgeSettings', project.id, { savedQueries: next });
  if (knToastError(r)) return;
  if (s.status) s.status.settings = r.settings;
  d.picked = null;
  full();
}

/** The name to keep the query under, with Save and Cancel. */
function SaveNameControls({ page }: Readonly<{ page: QueryPage }>) {
  const { d, full } = page;
  return (
    <>
      <input type="text" className="ws-input" data-kn-field="save-name" placeholder="Name of the query" aria-label="Name" />
      <button
        type="button"
        className="ws-ghost ws-ghost--sm"
        data-kn-act="save-ok"
        onClick={() => {
          void saveQuery(page);
        }}
      >
        Save
      </button>
      <button
        type="button"
        className="ws-ghost ws-ghost--sm"
        data-kn-act="save-cancel"
        onClick={() => {
          d.saving = false;
          full();
        }}
      >
        Cancel
      </button>
    </>
  );
}

/** Save the query under a name, or forget a saved one. */
function SaveControls({ page, saving }: Readonly<{ page: QueryPage; saving: boolean }>) {
  const { d, saved, hostRef, full } = page;
  const startSave = () => {
    d.saving = true;
    full(true);
    hostRef.current?.querySelector<HTMLInputElement>('[data-kn-field="save-name"]')?.focus();
  };
  if (saving) return <SaveNameControls page={page} />;
  return (
    <>
      <button type="button" className="ws-ghost ws-ghost--sm" data-kn-act="save" onClick={startSave}>
        <KnIcon name="plus" size={11} />
        <span>Save query</span>
      </button>
      {saved.length ? (
        <button
          type="button"
          className="ws-ghost ws-ghost--sm"
          data-kn-act="forget"
          title="Forget the saved query picked in the list"
          onClick={() => {
            void forgetQuery(page);
          }}
        >
          <KnIcon name="trash" size={11} />
        </button>
      ) : null}
    </>
  );
}

/** The examples and the saved queries, to write one in the query box. */
function ExampleSelect({ saved, onChange }: Readonly<{ saved: KnSavedQuery[]; onChange: (e: ChangeEvent<HTMLSelectElement>) => void }>) {
  return (
    <select className="ws-select" data-kn-field="example" aria-label="Examples" onChange={onChange}>
      <option value="">Examples…</option>
      {KnowledgeModel.CYPHER_EXAMPLES.map((q, i) => (
        <option value={`e${i}`} key={i}>
          {q.name}
        </option>
      ))}
      {saved.length ? (
        <optgroup label="Saved">
          {saved.map((q, i) => (
            <option value={`s${i}`} key={i}>
              {q.name}
            </option>
          ))}
        </optgroup>
      ) : null}
    </select>
  );
}

/** The graph asked: the code's, or the one of its coverage gaps. `graph` is the one the page was written with. */
function GraphSwitch({ d, graph, full }: Readonly<{ d: QueryView; graph: string; full: () => void }>) {
  return (
    <div className="kn-seg" role="tablist" aria-label="Graph">
      <button
        type="button"
        className={`kn-seg-btn${graph === 'code' ? ' active' : ''}`}
        data-kn-graph="code"
        title="The code graph"
        onClick={() => {
          d.graph = 'code';
          d.result = null;
          full();
        }}
      >
        Code
      </button>
      <button
        type="button"
        className={`kn-seg-btn${graph === 'missed' ? ' active' : ''}`}
        data-kn-graph="missed"
        title="The folders and files the index flagged (coverage gaps)"
        onClick={() => {
          d.graph = 'missed';
          d.result = null;
          full();
        }}
      >
        Gaps
      </button>
    </div>
  );
}

interface QueryBarProps {
  page: QueryPage;
  /** The graph and the saving as the page was written. */
  graph: string;
  saving: boolean;
  setText: (text: string) => void;
  run: () => Promise<void>;
}

/** The row above the query box: the examples and saved queries, the graph asked, saving, and Run. */
function QueryBar({ page, graph, saving, setText, run }: Readonly<QueryBarProps>) {
  const { d, saved, full } = page;
  const onExample = (e: ChangeEvent<HTMLSelectElement>) => {
    const v = e.currentTarget.value;
    const q = pickedQuery(v, saved);
    if (q) {
      setText(q.query);
      d.picked = v;
    }
  };
  return (
    <div className="kn-search-options">
      <ExampleSelect saved={saved} onChange={onExample} />
      <GraphSwitch d={d} graph={graph} full={full} />
      <span className="kn-spacer" />
      <SaveControls page={page} saving={saving} />
      <button
        type="button"
        className="ws-btn ws-btn--primary"
        data-kn-act="run"
        onClick={() => {
          void run();
        }}
      >
        <KnIcon name="play" size={12} />
        <span>Run</span>
      </button>
    </div>
  );
}

/** The labels and edges of the graph as chips that write one at the caret. */
function SchemaChips({ schema, insert }: Readonly<{ schema: NonNullable<KnOverviewData['schema']>; insert: (text: string) => () => void }>) {
  return (
    <div className="kn-chips kn-query-schema">
      {schema.labels.slice(0, 18).map((x, i) => (
        <button type="button" className="kn-chip" data-kn-insert={`:${x.label}`} key={`l${i}`} onClick={insert(`:${x.label}`)}>
          {x.label}
        </button>
      ))}
      {schema.edges.slice(0, 18).map((x, i) => (
        <button type="button" className="kn-chip kn-chip--edge" data-kn-insert={`[:${x.type}]`} key={`e${i}`} onClick={insert(`[:${x.type}]`)}>
          {x.type}
        </button>
      ))}
    </div>
  );
}

/** The schema chips need the Overview's schema: read it when the page has none, then draw again. */
function useSchemaRead({ project, folder, d, state: s, hostRef, full }: QueryPage, schema: KnOverviewData['schema']): void {
  useOnceAfterDraw(() => {
    if (!schema) {
      const data = knViewData(s, 'overview', folder);
      if (!data.loading && !data.schema) {
        void knLoadOverview(project, folder, data, knFolderStatus(s, folder)?.index?.indexed_at || '').then(() => {
          if (viewConnected(hostRef) && data.schema && !d.saving) full();
        });
      }
    }
  });
}

/** ⌘↵ in the query box runs the query (heard before the editor hears it). */
function useRunKey(slot: RefObject<HTMLDivElement | null>, run: () => Promise<void>): void {
  useLayoutEffect(() => {
    const host = present(slot.current, 'query box');
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
        e.preventDefault();
        e.stopPropagation();
        void run();
      }
    };
    host.addEventListener('keydown', onKey, true);
    return () => {
      host.removeEventListener('keydown', onKey, true);
    };
    // The page is drawn once: its `run` is the one of that draw.
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `run` is new at each render and `slot` is a ref: the listener stays the one added at the first draw
  }, []);
}

/** What writes into the query box: its whole text (a query picked), and a text at the caret (a schema chip). */
function queryWriters(d: QueryView, editor: RefObject<KnEditor | null>, textarea: RefObject<HTMLTextAreaElement | null>) {
  const setText = (text: string): void => {
    d.text = text;
    const ed = editor.current;
    if (ed) ed.dispatch({ changes: { from: 0, to: ed.state.doc.length, insert: text } });
    else if (textarea.current) textarea.current.value = text;
  };
  const insert = (text: string) => (): void => {
    const ed = editor.current;
    if (ed) {
      ed.dispatch(ed.state.replaceSelection(text));
      ed.focus();
      d.text = ed.state.doc.toString();
    } else setText(d.text + text);
  };
  return { setText, insert };
}

const QueryPageView = memo(function QueryPageView({ project, folder, state: s, hostRef, full }: KnowledgeViewProps & { full: (sync?: boolean) => void }) {
  const d = knQueryState(s, folder);
  const saved = s.status?.settings?.savedQueries || [];
  const schema = knViewData(s, 'overview', folder).schema;
  // What the page was written from: the markup of one draw does not follow the data after it.
  const [init] = useState(() => ({ text: d.text, graph: d.graph, saving: d.saving, editable: editorGlobal('createEditableViewer') }));
  const slot = useRef<HTMLDivElement | null>(null);
  const textarea = useRef<HTMLTextAreaElement | null>(null);
  const editor = useRef<KnEditor | null>(null);
  const api = useRef<QueryApi>({ paint: null });
  const page: QueryPage = { project, folder, d, state: s, saved, hostRef, full };

  const { setText, insert } = queryWriters(d, editor, textarea);
  const run = async (opts?: { more?: boolean }): Promise<void> => {
    const pending = knRunQuery(project, folder, d, opts);
    api.current.paint?.();
    await pending;
    if (viewConnected(hostRef)) api.current.paint?.();
  };

  // The editor is made once, when the page is drawn (not by an update of it).
  useQueryEditor(slot, editor, d, init.editable);
  useSchemaRead(page, schema);
  useRunKey(slot, run);

  return (
    <div className="kn-page">
      <QueryBar page={page} graph={init.graph} saving={init.saving} setText={setText} run={run} />
      <div className="kn-query-editor" data-kn-editor="" ref={slot}>
        {init.editable ? null : (
          <textarea
            className="ws-input mono kn-query-text"
            spellCheck={false}
            defaultValue={init.text}
            ref={textarea}
            onChange={(e) => {
              d.text = e.target.value;
            }}
          />
        )}
      </div>
      {schema ? <SchemaChips schema={schema} insert={insert} /> : null}
      <div data-kn-query-body="">
        <QueryResults d={d} api={api.current} run={run} />
      </div>
    </div>
  );
});

export function KnowledgeQuery(props: Readonly<KnowledgeViewProps>) {
  const [gen, full] = useFullRedraw();
  return <QueryPageView key={gen} {...props} full={full} />;
}
