// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Management page of the caches: what there is, filtered and sorted, and deleting one.
import * as React from 'react';
import { formatBytes } from '../../../../../shared/src/actions-model';
import { present } from '../../../../common/present';
import type { ManageController } from './controller';
import { ErrorState, Loading } from './pieces';
import { confirmEdit } from './confirm';
import { BranchIcon, GlobeIcon, SearchIcon, TrashIcon } from './icons';
import { plural, relative } from './format';
import type { Cache, CacheOptions, CachesAnswer, ManageSnapshot } from './types';

const SORTS: [string, string][] = [
  ['last_accessed_at', 'Last used'],
  ['created_at', 'Created'],
  ['size_in_bytes', 'Size'],
];

function CacheRow({ cache, canWrite, now, controller }: Readonly<{ cache: Cache; canWrite: boolean; now: Date; controller: ManageController }>) {
  const ask = (event: React.MouseEvent<HTMLButtonElement>) => {
    const target = event.currentTarget;
    confirmEdit(controller, {
      title: 'Delete cache?',
      body: (
        <>
          <p className="act-mono act-break">{target.dataset.key}</p>
          <p>The next run that needs it builds it again.</p>
        </>
      ),
      primaryLabel: 'Delete cache',
      danger: true,
      params: { kind: 'delete-cache', cacheId: Number(target.dataset.id) },
      after: () => {
        void controller.loadCaches({ quiet: true });
      },
    });
  };
  return (
    <div className="act-tr" role="row">
      <span role="cell" className="act-mono act-cache-key" title={`${cache.key}\nversion ${cache.version}\ncreated ${cache.createdAt || ''}`}>
        {cache.key}
      </span>
      <span role="cell">{formatBytes(cache.size)}</span>
      <span role="cell">
        <span className="act-branch">{cache.ref.replace(/^refs\/heads\//, '')}</span>
      </span>
      <span role="cell" title={cache.lastAccessedAt || ''}>
        {relative(cache.lastAccessedAt, now)}
      </span>
      <span role="cell">
        {canWrite ? (
          <button type="button" className="ws-btn ws-btn--sm ws-btn--icon" data-act="cache-delete" data-id={cache.id} data-key={cache.key} title="Delete cache" aria-label={`Delete cache ${cache.key}`} onClick={ask}>
            <TrashIcon size={12} />
          </button>
        ) : (
          ''
        )}
      </span>
    </div>
  );
}

/** A filter box that applies on Enter, on leaving it and on the search box's clear (the `search` event). */
interface CacheFilterProps {
  id: string;
  inputRef: React.RefObject<HTMLInputElement | null>;
  placeholder: string;
  title: string;
  small?: boolean;
  value: string;
  apply: () => void;
}

function CacheFilterInput({ id, inputRef: ref, placeholder, title, small, value, apply }: Readonly<CacheFilterProps>) {
  const latest = React.useRef(apply);
  latest.current = apply;
  React.useEffect(() => {
    const input = ref.current;
    /* v8 ignore if -- the ref of the box is set before the effect runs */ if (!input) return undefined;
    const onSearch = () => latest.current();
    input.addEventListener('search', onSearch);
    return () => input.removeEventListener('search', onSearch);
  }, [ref]);
  return (
    <label className={`pr-search act-search${small ? ' act-search--small' : ''}`} title={title}>
      {id === 'act-cache-key' ? <SearchIcon size={12} /> : <BranchIcon size={12} />}
      <input
        ref={ref}
        type="search"
        id={id}
        placeholder={placeholder}
        autoComplete="off"
        spellCheck={false}
        defaultValue={value}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            e.preventDefault();
            apply();
          }
        }}
        onBlur={apply}
      />
    </label>
  );
}

/** The boxes of the key and the branch, the order and its direction. */
function CacheFilters({ controller, opts }: Readonly<{ controller: ManageController; opts: CacheOptions }>) {
  const keyRef = React.useRef<HTMLInputElement>(null);
  const refRef = React.useRef<HTMLInputElement>(null);
  const apply = () => {
    const keyInput = keyRef.current;
    const refInput = refRef.current;
    /* v8 ignore next -- both boxes are mounted whenever a handler can run */ if (!keyInput || !refInput) return;
    const key = keyInput.value.trim();
    const ref = refInput.value.trim();
    if (controller.applyCacheFilter(key, ref)) {
      keyInput.value = key;
      refInput.value = ref;
    }
  };
  return (
    <div className="act-filters">
      <CacheFilterInput id="act-cache-key" inputRef={keyRef} placeholder="Filter caches by key" title="Caches whose key starts with this" value={opts.key} apply={apply} />
      <CacheFilterInput id="act-cache-ref" inputRef={refRef} placeholder="Branch" title="Caches of one branch" small value={opts.ref} apply={apply} />
      <div className="act-filter-menus">
        <select key={opts.sort} className="ws-select" id="act-cache-sort" aria-label="Sort caches" defaultValue={opts.sort} onChange={(e) => controller.setCacheSort(e.target.value)}>
          {SORTS.map(([value, label]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </select>
        <button type="button" className="ws-btn ws-btn--sm" data-act="cache-direction" title="Order" onClick={() => controller.toggleCacheDirection()}>
          {opts.direction === 'desc' ? 'Newest/largest first' : 'Oldest/smallest first'}
        </button>
      </div>
    </div>
  );
}

function noCachesWords(opts: CacheOptions): string {
  return opts.key || opts.ref ? 'No caches match.' : 'This repository has no caches.';
}

/** Under the filters: the caches, or why there are none to show. */
function CachesBody({ controller, snap, now }: Readonly<{ controller: ManageController; snap: ManageSnapshot; now: Date }>) {
  const { host } = controller;
  const { opts, entry } = snap.caches;
  const canWrite = host.canWrite();
  const caches = entry.data?.caches || [];
  if (!entry.data && entry.loading) return <Loading text="Reading caches…" />;
  if (!entry.data && entry.error) return <ErrorState entry={entry} what="The caches" host={host} />;
  if (!caches.length) return <div className="act-empty-list">{noCachesWords(opts)}</div>;
  return <CacheTable controller={controller} data={present(entry.data, 'caches')} caches={caches} opts={opts} canWrite={canWrite} now={now} />;
}

export function CachesPage({ controller, snap }: Readonly<{ controller: ManageController; snap: ManageSnapshot }>) {
  const { host } = controller;
  const { opts, entry } = snap.caches;
  const now = new Date();
  const head = (
    <>
      <div className="act-page-head">
        <div className="act-page-title">
          <h2>Caches</h2>
          {entry.data?.usage ? <span className="act-subtle">{`${plural(entry.data.usage.count, 'cache')} · ${formatBytes(entry.data.usage.size)} in all`}</span> : null}
        </div>
        <div className="act-page-actions">
          <button type="button" className="ws-btn ws-btn--sm ws-btn--icon" data-act="nav-github" data-page="caches" title="Open GitHub's Caches page here" onClick={() => host.openGitHubPage('caches')}>
            <GlobeIcon size={12} />
          </button>
        </div>
      </div>
      <CacheFilters controller={controller} opts={opts} />
    </>
  );
  return (
    <>
      {head}
      <CachesBody controller={controller} snap={snap} now={now} />
    </>
  );
}

function CacheTable({ controller, data, caches, opts, canWrite, now }: Readonly<{ controller: ManageController; data: CachesAnswer; caches: Cache[]; opts: CacheOptions; canWrite: boolean; now: Date }>) {
  const pages = Math.max(1, Math.ceil((data.total || 0) / (data.perPage || 30)));
  return (
    <>
      <div className="act-table act-caches" role="table">
        <div className="act-tr act-th" role="row">
          <span role="columnheader">Key</span>
          <span role="columnheader">Size</span>
          <span role="columnheader">Branch</span>
          <span role="columnheader">Last used</span>
          <span role="columnheader" />
        </div>
        {caches.map((cache) => (
          <CacheRow key={cache.id} cache={cache} canWrite={canWrite} now={now} controller={controller} />
        ))}
      </div>
      {pages > 1 ? (
        <div className="act-pager">
          <button type="button" className="ws-btn ws-btn--sm" data-act="cache-page" data-by="-1" disabled={opts.page <= 1} onClick={() => controller.cachePage(-1)}>
            Previous
          </button>
          <span>{`Page ${opts.page} of ${pages}`}</span>
          <button type="button" className="ws-btn ws-btn--sm" data-act="cache-page" data-by="1" disabled={opts.page >= pages} onClick={() => controller.cachePage(1)}>
            Next
          </button>
        </div>
      ) : null}
    </>
  );
}
