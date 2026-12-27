// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Pipelines list: filters by status, source, branch or tag and user, and a page of pipelines, each with its state,
// what it ran for, who started it, how long it took, and a link to its merge request.
import { useState } from 'react';
import type { KeyboardEvent, ReactElement } from 'react';
import { relative } from '../../actions/run/format';
import { SOURCE_FILTERS, STATUS_FILTERS, plural, shortSha, sourceWords, stateOf, titleOf, took } from './format';
import { ErrorBlock, Loading, OpenOnGitlab, PICONS, Pager, Status, Who, openOutside, Dotted } from './parts';
import type { PipelinesStore } from './store';
import type { Filters, Pipeline, PipelineList } from './types';

const mrUrl = (base: string, iid: number): string => `${base}/-/merge_requests/${iid}`;

/** What the pipeline ran for: its branch or tag, or the merge request, which opens on GitLab. */
function BranchCell({ pipeline, base }: Readonly<{ pipeline: Pipeline; base: string }>): ReactElement {
  const { mrIid } = pipeline;
  return (
    <div className="act-run-branch">
      {mrIid === null ? (
        <span className="act-branch" title={pipeline.ref}>
          {pipeline.ref}
        </span>
      ) : (
        <span className="act-branch">
          <button
            type="button"
            className="act-link"
            data-act="open-mr"
            title="Open the merge request on GitLab"
            onClick={(e) => {
              e.stopPropagation();
              openOutside(mrUrl(base, mrIid));
            }}
          >
            !{mrIid}
          </button>
        </span>
      )}
    </div>
  );
}

function Row({ pipeline, store, base, now }: Readonly<{ pipeline: Pipeline; store: PipelinesStore; base: string; now: Date }>): ReactElement {
  const open = (): void => store.go({ kind: 'pipeline', id: pipeline.id });
  const state = stateOf(pipeline.status);
  const onKey = (event: KeyboardEvent): void => {
    if (event.key === 'Enter' && event.target === event.currentTarget) open();
  };
  return (
    <div className="act-run" role="listitem" data-pipeline={pipeline.id} tabIndex={0} aria-label={`${state.a11y}: ${titleOf(pipeline)}`} onClick={open} onKeyDown={onKey}>
      <Status status={pipeline.status} />
      <div className="act-run-text">
        <div className="act-run-title">{titleOf(pipeline)}</div>
        <div className="act-run-meta">
          <Dotted
            parts={[
              `#${pipeline.iid ?? pipeline.id}`,
              sourceWords(pipeline.source),
              pipeline.user && (
                <>
                  started by <Who person={pipeline.user} />
                </>
              ),
              shortSha(pipeline.sha),
            ]}
          />
        </div>
      </div>
      <BranchCell pipeline={pipeline} base={base} />
      <div className="act-run-when">
        <span>
          {PICONS.refresh(11)}
          {relative(pipeline.updatedAt ?? pipeline.createdAt, now)}
        </span>
        <span>{took(pipeline, now) || 'not started'}</span>
      </div>
      <span onClick={(e) => e.stopPropagation()}>
        <OpenOnGitlab url={pipeline.webUrl} />
      </span>
    </div>
  );
}

/** The filters: the two that are lists apply at once, the two that are typed apply on Enter or when left. */
/** Object.keys, typed as the object's own keys. */
function keysOf<T extends object>(table: T): (keyof T & string)[];
function keysOf(table: object): string[] {
  return Object.keys(table);
}

function FilterBar({ store }: Readonly<{ store: PipelinesStore }>): ReactElement {
  const [typed, setTyped] = useState({ ref: store.filters.ref, username: store.filters.username });
  const apply = (extra: Partial<Filters> = {}): void => {
    const next = { ...typed, ...extra };
    const changed = keysOf(next).some((key) => next[key] !== store.filters[key]);
    if (changed) store.setFilters(next);
  };
  const text = (key: 'ref' | 'username', placeholder: string): ReactElement => (
    <label className="pr-search act-search act-search--small">
      {PICONS.search(12)}
      <input
        type="search"
        placeholder={placeholder}
        aria-label={placeholder}
        autoComplete="off"
        spellCheck={false}
        value={typed[key]}
        onChange={(e) => setTyped({ ...typed, [key]: e.target.value })}
        onBlur={() => apply()}
        onKeyDown={(e) => {
          if (e.key === 'Enter') apply();
        }}
      />
    </label>
  );
  const pick = (key: 'status' | 'source', label: string, options: { value: string; label: string }[]): ReactElement => (
    <select className="session-filter-select" style={{ flex: '0 0 auto' }} aria-label={label} value={store.filters[key]} onChange={(e) => apply({ [key]: e.target.value })}>
      <option value="">{label}</option>
      {options.map((option) => (
        <option key={option.value} value={option.value}>
          {option.label}
        </option>
      ))}
    </select>
  );
  return (
    <div className="act-filters">
      {pick('status', 'Any status', STATUS_FILTERS)}
      {pick('source', 'Any source', SOURCE_FILTERS)}
      {text('ref', 'Branch or tag')}
      {text('username', 'Username')}
    </div>
  );
}

function Head({ store }: Readonly<{ store: PipelinesStore }>): ReactElement {
  return (
    <div className="act-page-head">
      <div className="act-page-title">
        <h2>Pipelines</h2>
      </div>
      <div className="act-page-actions">
        <button type="button" className="ws-btn ws-btn--sm ws-btn--icon" data-act="refresh" title="Read again" aria-label="Read again" onClick={() => void store.loadList()}>
          {PICONS.refresh(13)}
        </button>
        <button type="button" className="ws-btn ws-btn--sm ws-btn--primary" data-act="run-pipeline" onClick={() => store.openDialog({ kind: 'run' })}>
          Run pipeline
        </button>
      </div>
    </div>
  );
}

function Count({ store, data, filtered }: Readonly<{ store: PipelinesStore; data: PipelineList; filtered: boolean }>): ReactElement {
  return (
    <div className="act-count">
      <span>
        {plural(data.items.length, 'pipeline')}
        {data.page > 1 ? `, page ${data.page}` : ''}
      </span>
      {filtered ? (
        <button type="button" className="act-link" data-act="clear-filter" onClick={() => store.setFilters({ status: '', ref: '', source: '', username: '' })}>
          Clear filters
        </button>
      ) : null}
      {store.list.error ? <span className="act-subtle">{store.list.error}</span> : null}
      <span className="act-auto" title="The list reads GitLab again every 30 seconds while it is on screen">
        Auto-refresh: 30s
      </span>
    </div>
  );
}

function Items({ store, base, filtered }: Readonly<{ store: PipelinesStore; base: string; filtered: boolean }>): ReactElement {
  const { list } = store;
  if (list.data?.items.length) {
    const now = new Date();
    return (
      <div className="act-runs" role="list">
        {list.data.items.map((pipeline) => (
          <Row key={pipeline.id} pipeline={pipeline} store={store} base={base} now={now} />
        ))}
      </div>
    );
  }
  if (list.data) return <div className="act-empty-list">{filtered ? 'No pipeline matches these filters.' : 'There are no pipelines yet.'}</div>;
  if (list.error) return <ErrorBlock error={list.error} code={list.code} what="The pipelines" onRetry={() => void store.loadList()} />;
  return <Loading text="Reading the pipelines…" />;
}

export function ListPage({ store, base }: Readonly<{ store: PipelinesStore; base: string }>): ReactElement {
  const { data } = store.list;
  const filtered = Object.values(store.filters).some(Boolean);
  return (
    <>
      <Head store={store} />
      <FilterBar key={JSON.stringify(store.filters)} store={store} />
      {data ? <Count store={store} data={data} filtered={filtered} /> : null}
      <Items store={store} base={base} filtered={filtered} />
      {data ? <Pager page={data.page} nextPage={data.nextPage} onPage={(page) => store.setListPage(page)} /> : null}
    </>
  );
}
