// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Node Knowledge tab's Search view (legacy renderKnowledgeSearch, knSearchResultsHtml in
// project-knowledge-explore.js): search_graph (names, BM25 text, meaning) or search_code (text
// in the source), with the symbol panel beside the results.
import { useLayoutEffect, useRef, useState } from 'react';
import type { RefObject, SubmitEvent } from 'react';
import { KnIcon } from './components';
import { KN_LABELS, KnOpt, KnSymbolRow, knErrorText, useFullRedraw, useOnceAfterDraw, useRepaint, viewConnected, knField } from './explore-common';
import { knOpenSymbolPanel, knRunSearch, knSearch } from './explore-state';
import type { SearchPage, SearchView } from './explore-state';
import { pageDeps } from './page-deps';
import type { KnowledgeViewProps } from './registry';
import { KnSymbolPanel } from './symbol';
import { knNumber, knOpenInFiles } from './state';
import type { KnProject } from './state';

/** What the page hands its parts: the results box repaints through it (legacy: paint()). */
interface SearchApi {
  paint: (() => void) | null;
}

const MORE = (onClick: () => void) => (
  <button type="button" className="ws-ghost ws-ghost--sm kn-more" data-kn-act="more" onClick={onClick}>
    More
  </button>
);

/** No match in the code: the graph has no file Git ignores (the agents read it, and a .env holds secrets), but the Files tab can search them. */
function NothingInCode({ project, folder, d }: Readonly<{ project: KnProject; folder: string; d: SearchView }>) {
  const searchIgnored = () => {
    pageDeps.openFilesSearch(project, { root: folder, include: d.filePattern.trim(), find: { query: d.query.trim(), isRegex: d.regex, includeIgnored: true } });
  };
  return (
    <div className="kn-empty">
      <p>Nothing found. The graph leaves out the files Git ignores, such as .env, so that their secrets do not reach the agents that read it.</p>
      <button type="button" className="ws-ghost ws-ghost--sm" data-kn-act="search-ignored" onClick={searchIgnored}>
        Search the ignored files in Files
      </button>
    </div>
  );
}

interface CodeHitsProps {
  project: KnProject;
  folder: string;
  d: SearchView;
  r: Extract<SearchPage, { kind: 'code' }>;
  run: (opts?: { more?: boolean }) => Promise<void>;
}

/** The matches of a code search: the symbols that hold them, then the lines outside any symbol. */
function CodeHits({ project, folder, d, r, run }: Readonly<CodeHitsProps>) {
  const rows = r.items.map((item, i) => <KnSymbolRow item={item} id={i} key={i} onClick={() => knOpenSymbolPanel(project, folder, item.qn)} extra={item.matches ? <span className="kn-result-meta">{`${item.matches.length} match${item.matches.length === 1 ? '' : 'es'}`}</span> : undefined} />);
  const raw = r.raw.map((m, i) => (
    <button
      type="button"
      className="kn-result kn-result--raw"
      data-kn-raw={i}
      key={i}
      onClick={() => {
        void knOpenInFiles(project, folder, m.file, m.line);
      }}
    >
      <span className="kn-result-name mono">{m.content.trim().slice(0, 160)}</span>
      <span className="kn-result-where">{`${m.file}:${m.line}`}</span>
    </button>
  ));
  return (
    <>
      <div className="kn-results-meta">{`${knNumber(r.total)} symbol${r.total === 1 ? '' : 's'} hold ${knNumber(r.matches)} match${r.matches === 1 ? '' : 'es'}`}</div>
      {rows}
      {raw.length ? (
        <>
          <div className="kn-results-meta">Outside any symbol</div>
          {raw}
        </>
      ) : null}
      {!rows.length && !raw.length ? <NothingInCode project={project} folder={folder} d={d} /> : null}
      {r.hasMore
        ? MORE(() => {
            void run({ more: true });
          })
        : null}
    </>
  );
}

interface SymbolHitsProps {
  project: KnProject;
  folder: string;
  r: Extract<SearchPage, { kind: 'symbols' }>;
  run: (opts?: { more?: boolean }) => Promise<void>;
}

/** The symbols a search found by name or words, then those close in meaning. */
function SymbolHits({ project, folder, r, run }: Readonly<SymbolHitsProps>) {
  const open = (qn: string) => knOpenSymbolPanel(project, folder, qn);
  const rows = r.items.map((item, i) => <KnSymbolRow item={item} id={i} key={i} onClick={() => open(item.qn)} />);
  const semantic = r.semantic.map((item, i) => <KnSymbolRow item={item} id={`s${i}`} key={i} onClick={() => open(item.qn)} />);
  const mode = r.mode ? ` · ${r.mode}` : '';
  const none = semantic.length ? null : <div className="kn-empty">Nothing found.</div>;
  return (
    <>
      <div className="kn-results-meta">{`${knNumber(r.total)} found${mode}`}</div>
      {rows.length ? rows : none}
      {r.hasMore
        ? MORE(() => {
            void run({ more: true });
          })
        : null}
      {semantic.length ? (
        <>
          <div className="kn-results-meta">Close in meaning</div>
          {semantic}
        </>
      ) : null}
    </>
  );
}

/** What the results box holds (legacy knSearchResultsHtml, and wireResults). */
function SearchResults({ project, folder, d, api, run }: Readonly<{ project: KnProject; folder: string; d: SearchView; api: SearchApi; run: (opts?: { more?: boolean }) => Promise<void> }>) {
  const repaint = useRepaint();
  useLayoutEffect(() => {
    api.paint = repaint;
    return () => {
      api.paint = null;
    };
  }, [api, repaint]);
  if (d.error) return <div className="kn-notice-error">{knErrorText(d.error)}</div>;
  if (d.loading && !d.results) return <div className="kn-loading">Searching…</div>;
  const r: SearchPage | null = d.results;
  if (!r) return <div className="kn-empty">Search the graph by name or words (“parse config”), by meaning, or the source text itself.</div>;
  if (r.kind === 'code') return <CodeHits project={project} folder={folder} d={d} r={r} run={run} />;
  return <SymbolHits project={project} folder={folder} r={r} run={run} />;
}

/** What the form and its options hold, into the data. */
function readSearchForm(hostRef: KnowledgeViewProps['hostRef'], d: SearchView): void {
  d.query = knField(hostRef, 'query')?.value || '';
  const label = knField(hostRef, 'label');
  if (label) d.label = label.value;
  const meaning = knField(hostRef, 'meaning');
  if (meaning) d.meaning = meaning.checked;
  const namePattern = knField(hostRef, 'namePattern');
  if (namePattern) d.namePattern = namePattern.value;
  const regex = knField(hostRef, 'regex');
  if (regex) d.regex = regex.checked;
  d.filePattern = knField(hostRef, 'filePattern')?.value || '';
}

/** The options under the search box: for symbols, or for code. `init` is what the page was written from. */
function SearchOptions({ init }: Readonly<{ init: Pick<SearchView, 'kind' | 'label' | 'meaning' | 'namePattern' | 'filePattern' | 'regex'> }>) {
  return (
    <div className="kn-search-options">
      {init.kind === 'symbols' ? (
        <>
          <select className="ws-select" data-kn-field="label" aria-label="Kind">
            {KN_LABELS.map((l) => (
              <KnOpt key={l} value={l} label={l || 'Any kind'} selected={l === init.label} />
            ))}
          </select>
          <label className="ws-check" title="Also find symbols whose code is about these words, not only named after them">
            <input type="checkbox" data-kn-field="meaning" defaultChecked={init.meaning} />
            By meaning
          </label>
          <input type="text" className="ws-input mono" data-kn-field="namePattern" defaultValue={init.namePattern} placeholder="name regex" spellCheck={false} aria-label="Name pattern (regular expression)" />
        </>
      ) : (
        <label className="ws-check">
          <input type="checkbox" data-kn-field="regex" defaultChecked={init.regex} />
          Regular expression
        </label>
      )}
      <input type="text" className="ws-input mono" data-kn-field="filePattern" defaultValue={init.filePattern} placeholder="files, e.g. src/**/*.ts" spellCheck={false} aria-label="File pattern" />
    </div>
  );
}

interface SearchFormProps {
  /** The data as the page was written from it. */
  init: Pick<SearchView, 'kind' | 'query'>;
  queryRef: RefObject<HTMLInputElement | null>;
  onSubmit: (e: SubmitEvent<HTMLFormElement>) => void;
  pickKind: (kind: string) => () => void;
}

/** Symbols or code, the words searched, and Search. */
function SearchForm({ init, queryRef, onSubmit, pickKind }: Readonly<SearchFormProps>) {
  return (
    <form className="kn-search-bar" data-kn-form="" onSubmit={onSubmit}>
      <div className="kn-seg" role="tablist" aria-label="Search in">
        <button type="button" className={`kn-seg-btn${init.kind === 'symbols' ? ' active' : ''}`} data-kn-kind="symbols" onClick={pickKind('symbols')}>
          Symbols
        </button>
        <button type="button" className={`kn-seg-btn${init.kind === 'code' ? ' active' : ''}`} data-kn-kind="code" onClick={pickKind('code')}>
          Code
        </button>
      </div>
      <input type="search" className="ws-input kn-search-input" data-kn-field="query" defaultValue={init.query} placeholder={init.kind === 'code' ? 'Text in the source' : 'Name or words, e.g. parse config'} spellCheck={false} aria-label="Search" ref={queryRef} />
      <button type="submit" className="ws-btn ws-btn--primary">
        <KnIcon name="search" size={12} />
        <span>Search</span>
      </button>
    </form>
  );
}

/** After the first draw: run a search asked from elsewhere, and put the caret after the words (unless a symbol is shown). */
function useFirstSearch(d: SearchView, run: () => Promise<void>, queryRef: RefObject<HTMLInputElement | null>): void {
  useOnceAfterDraw(() => {
    if (d.autorun) {
      d.autorun = false;
      void run();
    }
    const input = queryRef.current;
    if (input && !d.symbol) {
      input.focus();
      input.setSelectionRange(input.value.length, input.value.length);
    }
  });
}

function SearchPageView({ project, folder, state: s, hostRef, api, full }: KnowledgeViewProps & { api: SearchApi; full: (sync?: boolean) => void }) {
  const d = knSearch(s, folder);
  // What the page was written from: the markup of one draw does not follow the data after it.
  const [init] = useState(() => ({ kind: d.kind, query: d.query, label: d.label, meaning: d.meaning, namePattern: d.namePattern, filePattern: d.filePattern, regex: d.regex, symbol: !!d.symbol }));
  const queryRef = useRef<HTMLInputElement | null>(null);

  const run = async (opts?: { more?: boolean }): Promise<void> => {
    readSearchForm(hostRef, d);
    const pending = knRunSearch(project, folder, d, opts);
    api.paint?.();
    await pending;
    if (viewConnected(hostRef)) api.paint?.();
  };
  const onSubmit = (e: SubmitEvent<HTMLFormElement>) => {
    e.preventDefault();
    void run();
  };
  const pickKind = (kind: string) => () => {
    if (d.kind === kind) return;
    readSearchForm(hostRef, d);
    d.kind = kind;
    d.results = null;
    full(true);
    if (d.query.trim()) void run();
  };

  useFirstSearch(d, run, queryRef);

  return (
    <div className={`kn-split${init.symbol ? ' kn-split--open' : ''}`}>
      <div className="kn-split-list">
        <SearchForm init={init} queryRef={queryRef} onSubmit={onSubmit} pickKind={pickKind} />
        <SearchOptions init={init} />
        <div className="kn-results" data-kn-results="">
          <SearchResults project={project} folder={folder} d={d} api={api} run={run} />
        </div>
      </div>
      {init.symbol ? (
        <div className="kn-split-detail" data-kn-symbol="">
          <KnSymbolPanel project={project} folder={folder} d={d} />
        </div>
      ) : null}
    </div>
  );
}

export function KnowledgeSearch(props: Readonly<KnowledgeViewProps>) {
  const [gen, full] = useFullRedraw();
  const api = useRef<SearchApi>({ paint: null });
  return <SearchPageView key={gen} {...props} api={api.current} full={full} />;
}
