// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Actions view's Management pages in React: what actions-manage-view.js
// draws into the Actions tab's main area (#act-main): Caches, Runners and
// Deployments. ManageView draws the content of that area from the controller's
// snapshot (controller.ts); the tab around it (shell, sidebar, polling) is
// another part and reaches it through ManageHost. Same DOM, classes, text,
// dialogs and window.api calls as the legacy pages: their goldens
// (testing/golden/r8/__goldens__/manage-*.json) pin it.
import * as React from 'react';
import { pageDeps } from '../page-deps';
import { formatBytes, shortSha } from '../../../../../shared/src/actions-model';
import { ManageController } from './controller';
import { confirmEdit } from './confirm';
import { BranchIcon, DotsIcon, GlobeIcon, SearchIcon, StateIcon, TrashIcon } from './icons';
import type { StateInfo } from './icons';
import type {
  Cache, CacheOptions, CachesAnswer, Deployment, DeploymentsAnswer, Entry, ManageHost, ManagePage, ManageSnapshot, Notice, Runner, RunnersAnswer,
} from './types';

const plural = (n: number, word: string): string => `${n} ${n === 1 ? word : `${word}s`}`;

/** actRelative: the tab's relative time (prRelative), or the day when the page has none. */
function relative(iso: string | null | undefined, now: Date): string {
  return pageDeps.prRelative(iso, now);
}

function Loading({ text }: { text: string }) {
  return <div className="git-loading act-loading"><span className="git-loading-dot" />{text}</div>;
}

/** actErrorHtml. */
function ErrorState({ entry, what, host }: { entry: Entry<unknown>; what: string; host: ManageHost }) {
  const titles: Record<string, string> = {
    'gh-missing': 'The GitHub CLI is needed',
    'gh-auth': 'Sign in to GitHub',
    'no-github-remote': 'No GitHub remote',
    'not-found': 'Not found on GitHub',
    'rate-limited': 'GitHub needs a pause',
  };
  const title = (entry.errorCode && titles[entry.errorCode]) || `${what} could not be read`;
  const text = entry.errorCode === 'no-github-remote'
    ? 'GitHub Actions is shown for repositories on GitHub, and this one has no GitHub remote.'
    : entry.error;
  /* v8 ignore next -- an error screen is only drawn for a truthy error, so `text` is never empty */
  const shown = text || '';
  return (
    <div className="git-empty-state act-empty">
      <div className="git-empty-title">{title}</div>
      <div>{shown}</div>
      <button type="button" className="ws-btn ws-btn--sm" data-act="retry" onClick={() => host.retry()}>Try again</button>
    </div>
  );
}

// --- Caches ---

const SORTS: [string, string][] = [['last_accessed_at', 'Last used'], ['created_at', 'Created'], ['size_in_bytes', 'Size']];

function CacheRow({ cache, canWrite, now, controller }: { cache: Cache; canWrite: boolean; now: Date; controller: ManageController }) {
  const ask = (event: React.MouseEvent<HTMLButtonElement>) => {
    const target = event.currentTarget;
    confirmEdit(controller, {
      title: 'Delete cache?',
      body: <><p className="act-mono act-break">{target.dataset.key}</p><p>The next run that needs it builds it again.</p></>,
      primaryLabel: 'Delete cache',
      danger: true,
      params: { kind: 'delete-cache', cacheId: Number(target.dataset.id) },
      after: () => { void controller.loadCaches({ quiet: true }); },
    });
  };
  return (
    <div className="act-tr" role="row">
      <span role="cell" className="act-mono act-cache-key" title={`${cache.key}\nversion ${cache.version}\ncreated ${cache.createdAt || ''}`}>{cache.key}</span>
      <span role="cell">{formatBytes(cache.size)}</span>
      <span role="cell"><span className="act-branch">{cache.ref.replace(/^refs\/heads\//, '')}</span></span>
      <span role="cell" title={cache.lastAccessedAt || ''}>{relative(cache.lastAccessedAt, now)}</span>
      <span role="cell">
        {canWrite ? (
          <button type="button" className="ws-btn ws-btn--sm ws-btn--icon" data-act="cache-delete" data-id={cache.id} data-key={cache.key} title="Delete cache" aria-label={`Delete cache ${cache.key}`} onClick={ask}>
            <TrashIcon size={12} />
          </button>
        ) : ''}
      </span>
    </div>
  );
}

/** A filter box that applies on Enter, on leaving it and on the search box's clear (the `search` event). */
function CacheFilterInput({ id, inputRef: ref, placeholder, title, small, value, apply }: {
  id: string; inputRef: React.RefObject<HTMLInputElement | null>; placeholder: string; title: string; small?: boolean; value: string; apply: () => void;
}) {
  const latest = React.useRef(apply);
  latest.current = apply;
  React.useEffect(() => {
    const input = ref.current;
    /* v8 ignore if -- the ref of the box is set before the effect runs */ if (!input) return undefined;
    const onSearch = () => latest.current();
    input.addEventListener('search', onSearch);
    return () => input.removeEventListener('search', onSearch);
  }, []);
  return (
    <label className={`pr-search act-search${small ? ' act-search--small' : ''}`} title={title}>
      {id === 'act-cache-key' ? <SearchIcon size={12} /> : <BranchIcon size={12} />}
      <input
        ref={ref} type="search" id={id} placeholder={placeholder} autoComplete="off" spellCheck={false} defaultValue={value}
        onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); apply(); } }}
        onBlur={apply}
      />
    </label>
  );
}

export function CachesPage({ controller, snap }: { controller: ManageController; snap: ManageSnapshot }) {
  const { host } = controller;
  const { opts, entry } = snap.caches;
  const now = new Date();
  const keyRef = React.useRef<HTMLInputElement>(null);
  const refRef = React.useRef<HTMLInputElement>(null);
  const apply = () => {
    const keyInput = keyRef.current;
    const refInput = refRef.current;
    /* v8 ignore next -- both boxes are mounted whenever a handler can run */ if (!keyInput || !refInput) return;
    const key = keyInput.value.trim();
    const ref = refInput.value.trim();
    if (controller.applyCacheFilter(key, ref)) { keyInput.value = key; refInput.value = ref; }
  };
  const canWrite = host.canWrite();
  const head = (
    <>
      <div className="act-page-head">
        <div className="act-page-title">
          <h2>Caches</h2>
          {entry.data?.usage ? <span className="act-subtle">{`${plural(entry.data.usage.count, 'cache')} · ${formatBytes(entry.data.usage.size)} in all`}</span> : null}
        </div>
        <div className="act-page-actions">
          <button type="button" className="ws-btn ws-btn--sm ws-btn--icon" data-act="nav-github" data-page="caches" title="Open GitHub's Caches page here" onClick={() => host.openGitHubPage('caches')}><GlobeIcon size={12} /></button>
        </div>
      </div>
      <div className="act-filters">
        <CacheFilterInput id="act-cache-key" inputRef={keyRef} placeholder="Filter caches by key" title="Caches whose key starts with this" value={opts.key} apply={apply} />
        <CacheFilterInput id="act-cache-ref" inputRef={refRef} placeholder="Branch" title="Caches of one branch" small value={opts.ref} apply={apply} />
        <div className="act-filter-menus">
          <select key={opts.sort} className="ws-select" id="act-cache-sort" aria-label="Sort caches" defaultValue={opts.sort} onChange={e => controller.setCacheSort(e.target.value)}>
            {SORTS.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </select>
          <button type="button" className="ws-btn ws-btn--sm" data-act="cache-direction" title="Order" onClick={() => controller.toggleCacheDirection()}>
            {opts.direction === 'desc' ? 'Newest/largest first' : 'Oldest/smallest first'}
          </button>
        </div>
      </div>
    </>
  );
  let body: React.ReactNode;
  const caches = entry.data?.caches || [];
  if (!entry.data && entry.loading) body = <Loading text="Reading caches…" />;
  else if (!entry.data && entry.error) body = <ErrorState entry={entry} what="The caches" host={host} />;
  else if (!caches.length) body = <div className="act-empty-list">{opts.key || opts.ref ? 'No caches match.' : 'This repository has no caches.'}</div>;
  else body = <CacheTable controller={controller} entry={entry as Entry<CachesAnswer>} caches={caches} opts={opts} canWrite={canWrite} now={now} />;
  return <>{head}{body}</>;
}

function CacheTable({ controller, entry, caches, opts, canWrite, now }: {
  controller: ManageController; entry: Entry<CachesAnswer>; caches: Cache[]; opts: CacheOptions; canWrite: boolean; now: Date;
}) {
  const data = entry.data as CachesAnswer;
  const pages = Math.max(1, Math.ceil((data.total || 0) / (data.perPage || 30)));
  return (
    <>
      <div className="act-table act-caches" role="table">
        <div className="act-tr act-th" role="row"><span role="columnheader">Key</span><span role="columnheader">Size</span><span role="columnheader">Branch</span><span role="columnheader">Last used</span><span role="columnheader" /></div>
        {caches.map(cache => <CacheRow key={cache.id} cache={cache} canWrite={canWrite} now={now} controller={controller} />)}
      </div>
      {pages > 1 ? (
        <div className="act-pager">
          <button type="button" className="ws-btn ws-btn--sm" data-act="cache-page" data-by="-1" disabled={opts.page <= 1} onClick={() => controller.cachePage(-1)}>Previous</button>
          <span>{`Page ${opts.page} of ${pages}`}</span>
          <button type="button" className="ws-btn ws-btn--sm" data-act="cache-page" data-by="1" disabled={opts.page >= pages} onClick={() => controller.cachePage(1)}>Next</button>
        </div>
      ) : null}
    </>
  );
}

// --- Runners ---

const RUNNER_WORDS: Record<string, string> = { idle: 'Idle', active: 'Active', offline: 'Offline' };

/** actRunnerLabelsDialog. */
function runnerLabelsDialog(controller: ManageController, runner: Runner) {
  const custom = runner.labels.filter(l => l.custom).map(l => l.name);
  const fixed = runner.labels.filter(l => !l.custom).map(l => l.name);
  const labels = React.createRef<HTMLInputElement>();
  confirmEdit(controller, {
    title: `Labels of ${runner.name}`,
    body: (
      <div className="act-form">
        <p className="act-subtle">Set by GitHub: {fixed.length ? fixed.map((l, i) => <React.Fragment key={i}>{i ? ' ' : ''}<span className="act-label">{l}</span></React.Fragment>) : 'none'}</p>
        <label className="act-field"><span>Custom labels, separated by commas</span><input type="text" id="act-runner-labels" defaultValue={custom.join(', ')} spellCheck={false} ref={labels} /></label>
      </div>
    ),
    primaryLabel: 'Save labels',
    focusSelector: '#act-runner-labels',
    params: () => ({
      kind: 'runner-labels',
      runnerId: runner.id,
      labels: /* v8 ignore next -- @preserve the field is mounted while the dialog can be submitted */ (labels.current?.value ?? '').split(',').map(s => s.trim()).filter(Boolean),
    }),
    after: () => { void controller.loadRunners({ quiet: true }); },
  });
}

function openRunnerMenu(controller: ManageController, runner: Runner, anchor: HTMLElement) {
  pageDeps.showContextMenu([
    { label: 'Copy label', onClick: () => (window.api as unknown as { writeClipboard?: (text: string) => unknown })?.writeClipboard?.(runner.labels.map(l => l.name).join(', ')) },
    { label: 'Edit labels…', onClick: () => runnerLabelsDialog(controller, runner) },
    { sep: true },
    {
      label: 'Remove runner',
      danger: true,
      onClick: () => confirmEdit(controller, {
        title: `Remove ${runner.name}?`,
        body: <p>GitHub forgets the runner; the machine keeps its files. To use it again, configure it again.</p>,
        primaryLabel: 'Remove runner',
        danger: true,
        params: { kind: 'runner-remove', runnerId: runner.id },
        after: () => { void controller.loadRunners({ quiet: true }); },
      }),
    },
  ], { anchor });
}

export function RunnersPage({ controller, snap }: { controller: ManageController; snap: ManageSnapshot }) {
  const { host } = controller;
  const entry = snap.runners;
  const canAdmin = !!entry.data?.admin;
  const head = (
    <div className="act-page-head">
      <div className="act-page-title"><h2>Runners</h2><span className="act-subtle">Self-hosted runners of this repository</span></div>
      <div className="act-page-actions">
        <button type="button" className="ws-btn ws-btn--sm" data-act="nav-github" data-page="runners" title="GitHub-hosted runners and the organization's runners, on GitHub" onClick={() => host.openGitHubPage('runners')}><GlobeIcon size={11} /><span>GitHub-hosted runners</span></button>
        {canAdmin ? (
          <button type="button" className="ws-btn ws-btn--sm ws-btn--primary" data-act="nav-github" data-page="newRunner" title="GitHub's page with the commands that add one" onClick={() => host.openGitHubPage('newRunner')}><GlobeIcon size={11} /><span>New self-hosted runner</span></button>
        ) : null}
      </div>
    </div>
  );
  if (!entry.data && entry.loading) return <>{head}<Loading text="Reading runners…" /></>;
  if (!entry.data && entry.error) return <>{head}<ErrorState entry={entry} what="The runners" host={host} /></>;
  const data = entry.data as RunnersAnswer | null;
  if (!data) return head;
  if (!canAdmin) return <>{head}<div className="act-empty-list">GitHub shows a repository&apos;s self-hosted runners to its admins only, and your account is not one of them here.</div></>;
  const runners = data.runners || [];
  if (!runners.length) return <>{head}<div className="act-empty-list">This repository has no self-hosted runners. Its jobs run on GitHub-hosted runners, or on the organization&apos;s.</div></>;
  return (
    <>
      {head}
      <div className="act-table act-runners" role="table">
        <div className="act-tr act-th" role="row"><span role="columnheader">Runner</span><span role="columnheader">Status</span><span role="columnheader">Labels</span><span role="columnheader" /></div>
        {runners.map(r => (
          <div className="act-tr" role="row" key={r.id}>
            <span role="cell"><strong>{r.name}</strong>{' '}<span className="act-subtle">{`${r.os}${r.ephemeral ? ' · ephemeral' : ''}`}</span></span>
            <span role="cell"><span className={`act-runner-status act-runner-status--${r.status}`}>{`● ${RUNNER_WORDS[r.status] || r.status}`}</span></span>
            <span role="cell">{r.labels.map((l, i) => <React.Fragment key={l.name + i}>{i ? ' ' : null}<span className={`act-label${l.custom ? ' act-label--custom' : ''}`}>{l.name}</span></React.Fragment>)}</span>
            <span role="cell">
              <button type="button" className="ws-btn ws-btn--sm ws-btn--icon" data-act="runner-menu" data-id={r.id} title="Runner options" aria-label={`Options of ${r.name}`}
                onClick={e => openRunnerMenu(controller, r, e.currentTarget)}><DotsIcon size={13} /></button>
            </span>
          </div>
        ))}
      </div>
    </>
  );
}

// --- Deployments ---

const DEPLOY_BUCKETS: Record<string, string> = {
  active: 'success', success: 'success', inactive: 'neutral', destroyed: 'neutral', abandoned: 'cancelled', failure: 'failure', error: 'failure',
  in_progress: 'running', queued: 'queued', pending: 'queued', waiting: 'waiting',
};

/** actDeploymentState. */
export function deploymentState(d: Pick<Deployment, 'state' | 'status'>): StateInfo {
  const key = d.state === 'active' ? 'active' : (d.status || d.state);
  const bucket = (key && DEPLOY_BUCKETS[key]) || 'neutral';
  const label = key ? `${key.charAt(0).toUpperCase()}${key.slice(1).replace(/_/g, ' ')}` : '';
  return { bucket, label, a11y: label };
}

function DeploymentRow({ dep, now, host }: { dep: Deployment; now: Date; host: ManageHost }) {
  const state = deploymentState(dep);
  const actions = dep.actions;
  const log = actions ? (
    <button type="button" className="act-link" data-act="deploy-log" data-run={actions.runId} data-job={actions.jobId || ''}
      onClick={() => {
        const runId = Number(actions.runId);
        const jobId = Number(actions.jobId || '') || null;
        host.openRun(jobId ? { kind: 'job', runId, jobId, attempt: null } : { kind: 'run', runId, attempt: null, tab: 'summary' });
      }}>View logs</button>
  ) : (dep.logUrl ? (
    <button type="button" className="act-link" data-act="link-view" data-url={dep.logUrl} data-title={dep.environment} onClick={() => host.openLink('link-view', { url: /* v8 ignore next -- @preserve the button only shows with a log URL */ dep.logUrl || '', title: dep.environment })}>View logs</button>
  ) : '');
  return (
    <div className="act-tr" role="row">
      <span role="cell"><StateIcon state={state} size={13} />{' '}<strong>{dep.environment}</strong>{' '}<span className="act-subtle">{state.label}</span></span>
      <span role="cell">
        <span className="act-branch">{dep.ref || ''}</span>{' '}
        <button type="button" className="act-link act-mono" data-act="open-commit" data-sha={dep.sha} onClick={() => host.openLink('open-commit', { sha: dep.sha })}>{shortSha(dep.sha)}</button>
      </span>
      <span role="cell">{`${dep.creator || ''} · ${relative(dep.createdAt, now)}`}</span>
      <span role="cell">
        {log}
        {dep.environmentUrl ? <>{' '}<button type="button" className="act-link" data-act="link-browser" data-url={dep.environmentUrl} onClick={() => host.openLink('link-browser', { url: /* v8 ignore next -- @preserve the button only shows with a site URL */ dep.environmentUrl || '' })}>Open</button></> : null}
      </span>
    </div>
  );
}

export function DeploymentsPage({ controller, snap }: { controller: ManageController; snap: ManageSnapshot }) {
  const { host } = controller;
  const d = snap.deployments;
  const entry = d.entry;
  const now = new Date();
  const head = (
    <div className="act-page-head">
      <div className="act-page-title"><h2>Deployments</h2>{entry.data ? <span className="act-subtle">{plural(entry.data.totalCount || 0, 'deployment')}</span> : null}</div>
      <div className="act-page-actions">
        <button type="button" className="ws-btn ws-btn--sm ws-btn--icon" data-act="nav-github" data-page="deployments" title="Open GitHub's Deployments page here" onClick={() => host.openGitHubPage('deployments')}><GlobeIcon size={12} /></button>
      </div>
    </div>
  );
  if (!entry.data && entry.loading) return <>{head}<Loading text="Reading deployments…" /></>;
  if (!entry.data && entry.error) return <>{head}<ErrorState entry={entry} what="The deployments" host={host} /></>;
  const data = entry.data as DeploymentsAnswer | null;
  if (!data) return head;
  const envs = data.environments || [];
  const activeEnvs = envs.filter(e => e.active);
  const list = [...(data.deployments || []), ...d.more.flatMap(p => p.deployments || [])];
  const last = d.more.length ? d.more[d.more.length - 1] : data;
  return (
    <>
      {head}
      <div className="act-env-chips">
        <button type="button" className={`act-chip${!d.environment ? ' is-on' : ''}`} data-act="deploy-env" data-env="" onClick={() => controller.setEnvironment(null)}>All environments</button>
        {envs.map(e => (
          <button type="button" key={e.name} className={`act-chip${d.environment === e.name ? ' is-on' : ''}`} data-act="deploy-env" data-env={e.name} onClick={() => controller.setEnvironment(e.name || null)}>{e.name}</button>
        ))}
      </div>
      {activeEnvs.length ? (
        <div className="act-section">
          <div className="act-section-head"><h3>Active deployments</h3></div>
          <div className="act-env-cards">
            {activeEnvs.map((e) => {
              const active = e.active as NonNullable<typeof e.active>;
              return (
                <div className="act-env-card" key={e.name}>
                  <div className="act-env-name"><StateIcon state={{ bucket: 'success', label: 'Active', a11y: 'active' }} size={13} />{' '}{e.name}</div>
                  <div className="act-subtle">{`${active.ref || shortSha(active.sha)} · ${relative(active.createdAt, now)}${active.creator ? ` · ${active.creator}` : ''}`}</div>
                  {active.environmentUrl ? (
                    <button type="button" className="act-link" data-act="link-view" data-url={active.environmentUrl} data-title={e.name}
                      onClick={() => host.openLink('link-view', { url: /* v8 ignore next -- @preserve the button only shows with a site URL */ active.environmentUrl || '', title: e.name })}>{active.environmentUrl}</button>
                  ) : null}
                </div>
              );
            })}
          </div>
        </div>
      ) : null}
      <div className="act-section">
        <div className="act-section-head"><h3>Deployment history</h3></div>
        {list.length
          ? <div className="act-table act-deploys" role="table">{list.map((dep, i) => <DeploymentRow key={`${dep.id ?? ''}-${i}`} dep={dep} now={now} host={host} />)}</div>
          : <div className="act-empty-list">No deployments.</div>}
        {last?.hasNextPage ? <div className="act-pager"><button type="button" className="ws-btn ws-btn--sm" data-act="deploy-more" onClick={() => { void controller.loadMoreDeployments(); }}>Load more</button></div> : null}
      </div>
    </>
  );
}

// --- The page on screen ---

/**
 * The content of the Actions tab's main area for Caches, Runners or
 * Deployments (the tab's own `<section id="act-main">` wraps it).
 */
export function ManageView({ controller }: { controller: ManageController }): React.ReactElement {
  const snap = React.useSyncExternalStore(controller.subscribe, controller.getSnapshot);
  const page = snap.page === 'caches' ? <CachesPage controller={controller} snap={snap} />
    : snap.page === 'runners' ? <RunnersPage controller={controller} snap={snap} /> : <DeploymentsPage controller={controller} snap={snap} />;
  return <>{page}{snap.dialog ? <React.Fragment key={snap.dialog.key}>{snap.dialog.node}</React.Fragment> : null}</>;
}

// --- The harness of the golden tests ---

interface Golden<V> {
  loadLegacy(opts: object): Promise<object>;
  renderReact(element: React.ReactElement, opts: object): Promise<V>;
}

interface RenderOptions {
  results: Record<string, unknown>;
  time: number;
  project: { id: string; root: string };
  canWrite: boolean;
  scripts: string[];
  /** A loadLegacy hook run before the scripts (the Pull Requests helpers of tab.ts, in tests). */
  beforeScripts?: (env: { window: unknown }) => void;
}

/** index.html's helpers the pages call (dialogs, context menu, relative times), then ManageView inside the tab's <section id="act-main">. */
export async function renderManage<V>(golden: Golden<V>, options: RenderOptions): Promise<V> {
  const env = await golden.loadLegacy({ page: 'index', scripts: options.scripts, results: options.results, time: options.time, onScriptError: 'collect', beforeScripts: options.beforeScripts });
  const errors = (env as { errors: Error[] }).errors;
  if (errors.length) throw errors[0];
  let notice: Notice | null = null;
  const host: ManageHost = {
    projectId: options.project.id,
    repoPath: options.project.root,
    remote: () => null,
    canWrite: () => options.canWrite,
    setNotice: (next) => { notice = next; },
    setRate: () => {},
    loaded: () => {},
    setDialogOpen: () => {},
    refreshSoon: () => {},
    openRun: () => {},
    retry: () => {},
    openGitHubPage: () => {},
    openLink: () => {},
  };
  const controller = new ManageController(host);
  const react = await golden.renderReact(<section className="act-main" id="act-main"><ManageView controller={controller} /></section>, { env, lexical: true });
  const view = react as unknown as { run(fn: () => void): Promise<unknown>; go: (page: ManagePage) => Promise<unknown>; notice: () => Notice | null };
  view.go = (page: ManagePage) => view.run(() => controller.go(page));
  view.notice = () => notice;
  return react;
}
