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
import { editorGlobal } from '../../editor/factories';
import { KnIcon } from './components';
import { knErrorText, useFullRedraw, useOnceAfterDraw, useRepaint, useWhileDrawn, viewConnected } from './explore-common';
import { knLoadOverview } from './overview';
import type { KnOverviewData } from './overview';
import type { KnowledgeViewProps } from './registry';
import { knCall, knFolderStatus, knNumber, knToastError, knViewData } from './state';
import type { KnProject, KnResult, KnTabState } from './state';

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
  const d = knViewData<QueryView>(s, 'query', folder);
  if (!d.init) Object.assign(d, { init: true, text: (KnowledgeModel.CYPHER_EXAMPLES[0] as { query: string }).query, graph: 'code', result: null, loading: false, error: null, saving: false });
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
  if (r?.error) { d.error = r.error; return; }
  const page = KnowledgeModel.queryTable(r);
  d.result = more && d.result ? { ...page, rows: d.result.rows.concat(page.rows) } : page;
}

/** The members of the app's editor this view calls (a CodeMirror view). */
interface KnEditor {
  state: { doc: { toString(): string; length: number }; replaceSelection(text: string): unknown };
  dispatch(spec: unknown): void;
  focus(): void;
  destroy(): void;
}

type EditableViewerFn = (host: HTMLElement, text: string, name: string, options: { wrap: boolean; statusBar: boolean; onChange: () => void }) => KnEditor;

interface QueryApi {
  paint: (() => void) | null;
}

/** The query box's editor: made when the page is on screen, destroyed with it (a view left alone keeps its listeners on window). */
function useQueryEditor(slot: RefObject<HTMLDivElement | null>, editor: RefObject<KnEditor | null>, d: QueryView, make: EditableViewerFn | null): void {
  useWhileDrawn(() => {
    const host = slot.current;
    if (!host || !make) return undefined;
    // A query box: the editor without its status bar.
    editor.current = make(host, d.text, 'query.cypher', { wrap: true, statusBar: false, onChange: () => { d.text = (editor.current as KnEditor).state.doc.toString(); } });
    return () => { editor.current?.destroy(); editor.current = null; };
  });
}

/** The rows of the answer (legacy knQueryResultHtml, and its More button). */
export function QueryResults({ d, api, run }: { d: QueryView; api: QueryApi; run: (opts?: { more?: boolean }) => Promise<void> }) {
  const repaint = useRepaint();
  useLayoutEffect(() => {
    api.paint = repaint;
    return () => { api.paint = null; };
  }, [api, repaint]);
  if (d.error) return <div className="kn-notice-error">{knErrorText(d.error)}</div>;
  if (d.loading && !d.result) return <div className="kn-loading">Running…</div>;
  const r = d.result;
  if (!r) return <div className="kn-empty">Ask the graph in Cypher (read-only: MATCH, WHERE, WITH, RETURN, ORDER BY, aggregates). Run with ⌘↵.</div>;
  if (!r.rows.length) return <div className="kn-empty">No rows.</div>;
  return (
    <>
      <div className="kn-results-meta">{`${knNumber(r.rows.length)} of ${knNumber(r.total)} row${r.total === 1 ? '' : 's'}${r.truncated ? ' · cut short' : ''}`}</div>
      <div className="kn-table-wrap kn-table-wrap--query">
        <table className="kn-table">
          <thead><tr>{r.columns.map((c, i) => <th key={i}>{c}</th>)}</tr></thead>
          <tbody>
            {r.rows.map((row, i) => <tr key={i}>{row.map((v, j) => <td title={KnowledgeModel.cellText(v)} key={j}>{KnowledgeModel.cellText(v)}</td>)}</tr>)}
          </tbody>
        </table>
      </div>
      {r.hasMore ? <button type="button" className="ws-ghost ws-ghost--sm kn-more" data-kn-act="more" onClick={() => { void run({ more: true }); }}>More</button> : null}
    </>
  );
}

interface SavedQuery {
  name: string;
  query: string;
}

const QueryPageView = memo(function QueryPageView({ project, folder, state: s, hostRef, full }: KnowledgeViewProps & { full: (sync?: boolean) => void }) {
  const d = knQueryState(s, folder);
  const saved = ((s.status?.settings as { savedQueries?: SavedQuery[] } | undefined)?.savedQueries) || [];
  const schema = knViewData<KnOverviewData>(s, 'overview', folder).schema;
  // What the page was written from: the markup of one draw does not follow the data after it.
  const [init] = useState(() => ({ text: d.text, graph: d.graph, saving: d.saving, editable: editorGlobal('createEditableViewer') as unknown as EditableViewerFn | null }));
  const slot = useRef<HTMLDivElement | null>(null);
  const textarea = useRef<HTMLTextAreaElement | null>(null);
  const editor = useRef<KnEditor | null>(null);
  const api = useRef<QueryApi>({ paint: null });

  const setText = (text: string): void => {
    d.text = text;
    const ed = editor.current;
    if (ed) ed.dispatch({ changes: { from: 0, to: ed.state.doc.length, insert: text } });
    else if (textarea.current) textarea.current.value = text;
  };
  const run = async (opts?: { more?: boolean }): Promise<void> => {
    const pending = knRunQuery(project, folder, d, opts);
    api.current.paint?.();
    await pending;
    if (viewConnected(hostRef)) api.current.paint?.();
  };

  // The editor is made once, when the page is drawn (not by an update of it).
  useQueryEditor(slot, editor, d, init.editable);
  useOnceAfterDraw(() => {
    // The schema chips need the Overview's schema: read it when the page has none.
    if (!schema) {
      const data = knViewData<KnOverviewData>(s, 'overview', folder);
      if (!data.loading && !data.schema) {
        void knLoadOverview(project, folder, data, knFolderStatus(s, folder)?.index?.indexed_at || '').then(() => {
          if (viewConnected(hostRef) && data.schema && !d.saving) full();
        });
      }
    }
  });
  useLayoutEffect(() => {
    const host = slot.current as HTMLDivElement;
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); void run(); }
    };
    host.addEventListener('keydown', onKey, true);
    return () => { host.removeEventListener('keydown', onKey, true); };
  // The page is drawn once: its `run` is the one of that draw.
  }, []);

  const onExample = (e: ChangeEvent<HTMLSelectElement>) => {
    const v = e.currentTarget.value;
    const q = v.startsWith('e') ? KnowledgeModel.CYPHER_EXAMPLES[Number(v.slice(1))] : v.startsWith('s') ? saved[Number(v.slice(1))] : null;
    if (q) { setText(q.query); d.picked = v; }
  };
  const insert = (text: string) => () => {
    const ed = editor.current;
    if (ed) { ed.dispatch(ed.state.replaceSelection(text)); ed.focus(); d.text = ed.state.doc.toString(); } else setText(d.text + text);
  };
  const startSave = () => {
    d.saving = true;
    full(true);
    hostRef.current?.querySelector<HTMLInputElement>('[data-kn-field="save-name"]')?.focus();
  };
  const saveOk = async () => {
    const name = hostRef.current?.querySelector<HTMLInputElement>('[data-kn-field="save-name"]')?.value.trim() || d.text.trim().slice(0, 40);
    const next = saved.filter(q => q.name !== name).concat({ name, query: d.text });
    const r = await knCall<KnResult>('setKnowledgeSettings', project.id, { savedQueries: next });
    if (knToastError(r)) return;
    if (s.status) s.status.settings = r.settings;
    d.saving = false;
    full();
  };
  const forget = async () => {
    if (!d.picked || !d.picked.startsWith('s')) return;
    const next = saved.filter((_q, i) => `s${i}` !== d.picked);
    const r = await knCall<KnResult>('setKnowledgeSettings', project.id, { savedQueries: next });
    if (knToastError(r)) return;
    if (s.status) s.status.settings = r.settings;
    d.picked = null;
    full();
  };

  return (
    <div className="kn-page">
      <div className="kn-search-options">
        <select className="ws-select" data-kn-field="example" aria-label="Examples" onChange={onExample}>
          <option value="">Examples…</option>
          {KnowledgeModel.CYPHER_EXAMPLES.map((q, i) => <option value={`e${i}`} key={i}>{q.name}</option>)}
          {saved.length ? <optgroup label="Saved">{saved.map((q, i) => <option value={`s${i}`} key={i}>{q.name}</option>)}</optgroup> : null}
        </select>
        <div className="kn-seg" role="tablist" aria-label="Graph">
          <button type="button" className={`kn-seg-btn${init.graph === 'code' ? ' active' : ''}`} data-kn-graph="code" title="The code graph" onClick={() => { d.graph = 'code'; d.result = null; full(); }}>Code</button>
          <button type="button" className={`kn-seg-btn${init.graph === 'missed' ? ' active' : ''}`} data-kn-graph="missed" title="The folders and files the index flagged (coverage gaps)" onClick={() => { d.graph = 'missed'; d.result = null; full(); }}>Gaps</button>
        </div>
        <span className="kn-spacer" />
        {init.saving
          ? (
            <>
              <input type="text" className="ws-input" data-kn-field="save-name" placeholder="Name of the query" aria-label="Name" />
              <button type="button" className="ws-ghost ws-ghost--sm" data-kn-act="save-ok" onClick={() => { void saveOk(); }}>Save</button>
              <button type="button" className="ws-ghost ws-ghost--sm" data-kn-act="save-cancel" onClick={() => { d.saving = false; full(); }}>Cancel</button>
            </>
          )
          : (
            <>
              <button type="button" className="ws-ghost ws-ghost--sm" data-kn-act="save" onClick={startSave}><KnIcon name="plus" size={11} /><span>Save query</span></button>
              {saved.length ? <button type="button" className="ws-ghost ws-ghost--sm" data-kn-act="forget" title="Forget the saved query picked in the list" onClick={() => { void forget(); }}><KnIcon name="trash" size={11} /></button> : null}
            </>
          )}
        <button type="button" className="ws-btn ws-btn--primary" data-kn-act="run" onClick={() => { void run(); }}><KnIcon name="play" size={12} /><span>Run</span></button>
      </div>
      <div className="kn-query-editor" data-kn-editor="" ref={slot}>
        {init.editable ? null : <textarea className="ws-input mono kn-query-text" spellCheck={false} defaultValue={init.text} ref={textarea} onChange={(e) => { d.text = e.target.value; }} />}
      </div>
      {schema
        ? (
          <div className="kn-chips kn-query-schema">
            {schema.labels.slice(0, 18).map((x, i) => <button type="button" className="kn-chip" data-kn-insert={`:${x.label}`} key={`l${i}`} onClick={insert(`:${x.label}`)}>{x.label}</button>)}
            {schema.edges.slice(0, 18).map((x, i) => <button type="button" className="kn-chip kn-chip--edge" data-kn-insert={`[:${x.type}]`} key={`e${i}`} onClick={insert(`[:${x.type}]`)}>{x.type}</button>)}
          </div>
        )
        : null}
      <div data-kn-query-body=""><QueryResults d={d} api={api.current} run={run} /></div>
    </div>
  );
});

export function KnowledgeQuery(props: KnowledgeViewProps) {
  const [gen, full] = useFullRedraw();
  return <QueryPageView key={gen} {...props} full={full} />;
}

