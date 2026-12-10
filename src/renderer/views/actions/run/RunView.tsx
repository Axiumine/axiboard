// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The run page and the job page of the Actions tab (actions-run-view.js) as one
// React view: it reads the run and the job with window.api, keeps what the
// legacy code kept in its repository data (steps open, logs, folded groups,
// timestamps, the log search, the graph's open nodes and zoom), and renders the
// content of #act-main. What belongs to the tab around it (the sidebar, the
// notice line, going to another page, menus, the workflow file) comes through
// `host`. Not wired yet.
import * as React from 'react';
import { PICONS as MENU_ICONS } from '../../../ui/icons';
import { ConfirmDialog } from './ConfirmDialog';
import type { DialogHandle } from './ConfirmDialog';
import { AM } from './format';
import { JobPage } from './JobPage';
import { PICONS } from './icons';
import { RunPage, fitZoom } from './RunPage';
import type { ConfirmRequest, Entry, JobAnswer, JobInfo, MenuItem, RunAnswer, RunInfo, RunViewProps, StepLog, StepLogAnswer } from './types';

type Api = Record<string, ((...args: unknown[]) => Promise<unknown>) | undefined>;
type Answer<T> = Partial<T> & { ok?: boolean; error?: string; code?: string };

/** Call a preload method; a missing one or a throw comes back as { error } (actApi). */
async function actApi<T>(name: string, ...args: unknown[]): Promise<Answer<T>> {
  const fn = (window as unknown as { api?: Api }).api?.[name];
  if (typeof fn !== 'function') return { error: 'This version of Axiboard cannot do that.' } as Answer<T>;
  try {
    return ((await fn(...args)) || { error: 'No answer from Axiboard.' }) as Answer<T>;
  } catch (err) {
    return { error: err instanceof Error ? err.message : String(err) } as Answer<T>;
  }
}

const entry = <T,>(): Entry<T> => ({ data: null, error: null, errorCode: null, loading: false, request: 0 });
const runKey = (runId: number | string, attempt: number | null | undefined): string => `${runId}@${attempt || ''}`;

interface Store {
  runs: Map<string, Entry<RunAnswer>>;
  jobs: Map<string, Entry<JobAnswer>>;
  stepLogs: Map<string, StepLog>;
  openSteps: Map<string, Set<number>>;
  folded: Map<string, Set<number>>;
  timestamps: boolean;
  logSearch: string;
  logHit: number;
  current: number | null;
  graphOpen: Set<string>;
  zoom: number;
  seq: number;
  /** The time of the last paint: what the page's relative times and running durations are computed against. */
  now: Date;
}

const newStore = (): Store => ({
  runs: new Map(), jobs: new Map(), stepLogs: new Map(), openSteps: new Map(), folded: new Map(),
  timestamps: false, logSearch: '', logHit: 0, current: null, graphOpen: new Set(), zoom: 1, seq: 0, now: new Date(),
});

const GHOST_ERRORS: Record<string, string> = {
  'gh-missing': 'The GitHub CLI is needed',
  'gh-auth': 'Sign in to GitHub',
  'no-github-remote': 'No GitHub remote',
  'not-found': 'Not found on GitHub',
  'rate-limited': 'GitHub needs a pause',
};

function ErrorBlock({ entry: e, what, onRetry }: { entry: Entry<unknown>; what: string; onRetry: () => void }): React.ReactElement {
  const title = (e.errorCode && GHOST_ERRORS[e.errorCode]) || `${what} could not be read`;
  const text = e.errorCode === 'no-github-remote' ? 'GitHub Actions is shown for repositories on GitHub, and this one has no GitHub remote.' : e.error;
  return <div className="git-empty-state act-empty"><div className="git-empty-title">{title}</div><div>{text || ''}</div><button type="button" className="ws-btn ws-btn--sm" data-act="retry" onClick={onRetry}>Try again</button></div>;
}

const Loading = ({ text }: { text: string }) => <div className="git-loading act-loading"><span className="git-loading-dot" />{text}</div>;

function BackHead({ title, onBack }: { title: string; onBack: () => void }): React.ReactElement {
  return <div className="act-page-head"><div className="act-page-title"><button type="button" className="act-back act-back--inline" data-act="back" onClick={onBack}>{PICONS.back(12)}</button><h2>{title}</h2></div></div>;
}

function findJob(store: Store, jobId: number | string): JobInfo | null {
  const e = store.jobs.get(String(jobId));
  if (e?.data?.job) return e.data.job;
  for (const run of store.runs.values()) {
    const job = (run.data?.jobs || []).find(j => String(j.id) === String(jobId));
    if (job) return job;
  }
  return null;
}

interface OpenDialog extends ConfirmRequest { key: number; focusSelector?: string; extra?: React.ReactNode }

export function RunView(props: RunViewProps): React.ReactElement {
  const { projectId, repoPath, remote, canWrite, repo, page, host, refreshToken = 0, keep } = props;
  const storeRef = React.useRef<{ id: string; store: Store } | null>(null);
  const scope = `${projectId}|${repoPath}|${remote || ''}`;
  if (keep) {
    // The tab's repository data keeps the store across visits, as the legacy view kept it there.
    let kept = keep.get('run-store') as { id: string; store: Store } | undefined;
    if (!kept || kept.id !== scope) { kept = { id: scope, store: newStore() }; keep.set('run-store', kept); }
    storeRef.current = kept;
  } else if (!storeRef.current || storeRef.current.id !== scope) storeRef.current = { id: scope, store: newStore() };
  const store = storeRef.current.store;
  const [version, bump] = React.useReducer((n: number) => n + 1, 0);
  const searchRef = React.useRef<HTMLInputElement>(null);
  const [hitsLabel, setHitsLabel] = React.useState('');
  const [dialog, setDialog] = React.useState<OpenDialog | null>(null);
  const dialogHandle = React.useRef<DialogHandle>(null);
  const alive = React.useRef(true);
  const latest = React.useRef({ props });
  latest.current = { props };
  const searchTimer = React.useRef<ReturnType<typeof setTimeout> | null>(null);

  React.useEffect(() => { alive.current = true; return () => { alive.current = false; if (searchTimer.current) clearTimeout(searchTimer.current); }; }, []);

  // The tab holds back its polling while a dialog is open (actConfirm's state.dialogOpen).
  const dialogShown = !!dialog;
  const dialogWas = React.useRef(dialogShown);
  React.useEffect(() => {
    if (dialogWas.current === dialogShown) return;
    dialogWas.current = dialogShown;
    latest.current.props.host.dialog?.(dialogShown);
  }, [dialogShown]);

  /** A repaint of the page: what the legacy code did by writing innerHTML (a marked hit does not survive it). */
  const repaint = React.useCallback(() => {
    store.current = null;
    store.now = new Date();
    if (!alive.current) return;
    bump();
    latest.current.props.host.changed?.();
  }, [store]);

  const opts = React.useCallback((extra: Record<string, unknown>) => (remote ? { remote, ...extra } : { ...extra }), [remote]);

  // --- Reading ---

  const loadStepLog = React.useCallback(async (jobId: number, step: number) => {
    const key = `${jobId}/${step}`;
    const kept = store.stepLogs.get(key);
    if (kept && ('loading' in kept || 'text' in kept)) return;
    store.stepLogs.set(key, { loading: true });
    repaint();
    const result = await actApi<StepLogAnswer>('getActionsStepLog', projectId, repoPath, opts({ jobId: Number(jobId), step: Number(step) }));
    store.stepLogs.set(key, result.ok ? { text: result.text as string, truncated: !!result.truncated } : { error: result.error as string, pending: !!result.pending });
    while (store.stepLogs.size > 200) store.stepLogs.delete(store.stepLogs.keys().next().value as string);
    repaint();
  }, [store, projectId, repoPath, opts, repaint]);

  /** The steps a job opens on, as GitHub does: the failed ones, and the one running now. */
  const openStepsOf = React.useCallback((job: JobInfo, before: JobInfo | null) => {
    const key = String(job.id);
    const first = !store.openSteps.has(key);
    if (first) store.openSteps.set(key, new Set());
    const open = store.openSteps.get(key) as Set<number>;
    for (const step of job.steps || []) {
      const was = before && (before.steps || []).find(s => s.number === step.number);
      if (first && (step.conclusion === 'failure' || step.status === 'in_progress')) open.add(step.number);
      if (!first && step.status === 'in_progress' && was && was.status !== 'in_progress') open.add(step.number);
      if (open.has(step.number) && step.status === 'completed' && (!was || was.status !== 'completed' || !store.stepLogs.has(`${key}/${step.number}`))) {
        void loadStepLog(job.id, step.number);
      }
    }
  }, [store, loadStepLog]);

  const loadRun = React.useCallback(async (runId: number, attempt: number | null, quiet: boolean) => {
    const key = runKey(runId, attempt);
    if (!store.runs.has(key)) {
      store.runs.set(key, entry<RunAnswer>());
      keep?.set(`run:${key}`, store.runs.get(key));
    }
    const e = store.runs.get(key) as Entry<RunAnswer>;
    const request = ++store.seq;
    e.request = request;
    e.loading = true;
    if (!quiet && !e.data) repaint();
    const result = await actApi<RunAnswer>('getActionsRun', projectId, repoPath, opts({ runId: Number(runId), attempt: attempt || null }));
    if (e.request !== request) return;
    e.loading = false;
    if (result.ok) {
      e.data = result as RunAnswer;
      e.error = null;
      if (result.rate) latest.current.props.host.rate?.(result.rate);
    } else {
      e.error = result.error ?? null;
      e.errorCode = result.code || null;
      if (quiet && e.data) latest.current.props.host.notice({ kind: 'error', text: result.error || '' });
    }
    while (store.runs.size > 30) {
      const oldest = store.runs.keys().next().value as string;
      store.runs.delete(oldest);
      keep?.delete(`run:${oldest}`);
    }
    repaint();
    latest.current.props.host.loaded?.('run', result.ok ? result as RunAnswer : null);
  }, [store, projectId, repoPath, opts, repaint, keep]);

  const loadJob = React.useCallback(async (jobId: number, quiet: boolean) => {
    const key = String(jobId);
    if (!store.jobs.has(key)) {
      store.jobs.set(key, entry<JobAnswer>());
      keep?.set(`job:${key}`, store.jobs.get(key));
    }
    const e = store.jobs.get(key) as Entry<JobAnswer>;
    const request = ++store.seq;
    e.request = request;
    e.loading = true;
    if (!quiet && !e.data) repaint();
    const result = await actApi<JobAnswer>('getActionsJob', projectId, repoPath, opts({ jobId: Number(jobId) }));
    if (e.request !== request) return;
    e.loading = false;
    const before = e.data?.job || null;
    if (result.ok) {
      e.data = result as JobAnswer;
      e.error = null;
      if (result.rate) latest.current.props.host.rate?.(result.rate);
    } else {
      e.error = result.error ?? null;
      e.errorCode = result.code || null;
    }
    while (store.jobs.size > 40) {
      const oldest = store.jobs.keys().next().value as string;
      store.jobs.delete(oldest);
      keep?.delete(`job:${oldest}`);
    }
    if (result.ok) openStepsOf((result as JobAnswer).job, before);
    repaint();
    latest.current.props.host.loaded?.('job', result.ok ? result as JobAnswer : null);
  }, [store, projectId, repoPath, opts, repaint, openStepsOf, keep]);

  const pageKey = page.kind === 'job' ? `job:${page.runId}:${page.jobId}:${page.attempt || ''}` : `run:${page.runId}:${page.attempt || ''}`;
  const lastToken = React.useRef(refreshToken);
  React.useEffect(() => {
    const quiet = lastToken.current !== refreshToken;
    lastToken.current = refreshToken;
    void loadRun(page.runId, page.attempt, quiet);
    if (page.kind === 'job') void loadJob(page.jobId, quiet);
  }, [pageKey, refreshToken, scope]);

  // --- Acting ---

  const run: RunInfo | null = store.runs.get(runKey(page.runId, page.attempt))?.data?.run || null;
  const runEntry = store.runs.get(runKey(page.runId, page.attempt));

  const edit = React.useCallback((request: ConfirmRequest, focusSelector?: string) => {
    setDialog({ ...request, key: Date.now(), focusSelector });
  }, []);

  const confirm = React.useCallback((request: ConfirmRequest) => edit(request), [edit]);

  const saveLog = React.useCallback(async (extra: Record<string, unknown>) => {
    const result = await actApi<{ message?: string; cancelled?: boolean }>('saveActionsLog', projectId, repoPath, opts(extra));
    if ((result as { cancelled?: boolean })?.cancelled) return;
    host.notice(result?.ok ? { kind: 'ok', text: (result as { message?: string }).message || 'Saved.' } : { kind: 'error', text: result?.error || 'The log could not be saved.' });
  }, [projectId, repoPath, opts, host]);

  const saveArtifact = React.useCallback(async (runId: number, name: string) => {
    host.notice({ kind: 'busy', text: `Downloading ${name}…` });
    const result = await actApi<{ message?: string; cancelled?: boolean }>('saveActionsArtifact', projectId, repoPath, opts({ runId, name }));
    if ((result as { cancelled?: boolean })?.cancelled) { host.notice(null); return; }
    host.notice(result?.ok ? { kind: 'ok', text: (result as { message?: string }).message || 'Downloaded.' } : { kind: 'error', text: result?.error || 'The artifact could not be downloaded.' });
  }, [projectId, repoPath, opts, host]);

  const cancelDialog = (r: RunInfo) => confirm({
    title: `Cancel workflow run #${r.number}?`,
    body: <><p>{r.title}</p><p className="act-subtle">Steps that run <code>always()</code> still run. If the run does not stop, Force cancel is in the "…" menu.</p></>,
    primaryLabel: 'Cancel workflow', cancelLabel: 'Keep running', danger: true, params: { kind: 'cancel', runId: r.id },
  });

  const reviewDialog = (r: RunInfo, pending: NonNullable<RunAnswer['pendingDeployments']>) => {
    const mine = pending.filter(p => p.canApprove);
    if (!mine.length) return;
    let reject = false;
    setDialog({
      key: Date.now(),
      title: 'Review pending deployments',
      body: (
        <div className="act-form">
          {mine.map(p => <label key={p.environment.id} className="act-check"><input type="checkbox" data-env={p.environment.id} defaultChecked /> <span>{p.environment.name}</span></label>)}
          <label className="act-field"><span>Leave a comment</span><textarea id="act-review-comment" rows={3} maxLength={65536} /></label>
          <button type="button" className="ws-btn ws-btn--sm ws-btn--danger act-review-reject" data-reject="1" onClick={() => { reject = true; dialogHandle.current?.submit(); setTimeout(() => { reject = false; }, 0); }}>Reject</button>
        </div>
      ),
      primaryLabel: 'Approve and deploy',
      focusSelector: '#act-review-comment',
      params: (el: HTMLElement) => {
        const ids = [...el.querySelectorAll<HTMLInputElement>('[data-env]')].filter(x => x.checked).map(x => Number(x.dataset.env));
        if (!ids.length) throw new Error('Choose at least one environment.');
        return { kind: 'review-deployments', runId: r.id, environmentIds: ids, state: reject ? 'rejected' : 'approved', comment: (el.querySelector('#act-review-comment') as HTMLTextAreaElement).value };
      },
    });
  };

  const submitDialog = async (d: OpenDialog, el: HTMLElement) => {
    const values = typeof d.params === 'function' ? d.params(el) : d.params;
    const result = await actApi<{ message?: string }>('editActions', projectId, repoPath, opts(values));
    if (!result?.ok) throw new Error(result?.error || 'GitHub did not do it.');
    setDialog(null);
    host.notice({ kind: 'ok', text: (result as { message?: string }).message || 'Done.' });
    d.after?.();
    host.refreshSoon?.();
  };

  const toggleSet = (map: Map<string, Set<number>>, key: string, n: number) => {
    const set = map.get(key) || new Set<number>();
    if (set.has(n)) set.delete(n); else set.add(n);
    map.set(key, set);
  };

  const onAct = (e: React.MouseEvent<HTMLElement>): void => {
    const target = e.currentTarget;
    const act = target.dataset.act;
    const entryData = runEntry?.data || null;
    switch (act) {
      case 'back': host.back(); return;
      case 'retry': return;
      case 'run-tab': host.go({ kind: 'run', runId: page.runId, attempt: page.attempt, tab: target.dataset.tab || 'summary' }); return;
      case 'open-job': {
        const job = findJob(store, target.dataset.id as string);
        host.go({ kind: 'job', runId: page.runId || (job?.runId as number), jobId: Number(target.dataset.id), attempt: page.attempt || null }, { replace: page.kind === 'job' });
        return;
      }
      case 'graph-toggle': {
        const key = target.dataset.key as string;
        if (store.graphOpen.has(key)) store.graphOpen.delete(key); else store.graphOpen.add(key);
        repaint();
        return;
      }
      case 'zoom': {
        const by = Number(target.dataset.by);
        store.zoom = by === 0
          ? fitZoom(target.closest('.act-graph-wrap')?.querySelector('.act-graph-scroll'))
          : Math.min(1.6, Math.max(0.4, Math.round((store.zoom + by * 0.1) * 10) / 10));
        repaint();
        return;
      }
      case 'attempt-menu': {
        if (!entryData) return;
        const total = entryData.attempts || 1;
        const items: MenuItem[] = [];
        for (let n = total; n >= 1; n--) {
          items.push({ label: n === total ? `Latest #${n}` : `Attempt #${n}`, icon: n === entryData.attempt ? MENU_ICONS.check(12) : '', onClick: () => host.go({ kind: 'run', runId: page.runId, attempt: n === total ? null : n, tab: page.kind === 'run' ? page.tab || 'summary' : 'summary' }, { replace: true }) });
        }
        host.menu(items, target);
        return;
      }
      case 'rerun-menu': {
        if (!run || !entryData) return;
        const failed = (entryData.jobs || []).some(j => ['failure', 'cancelled', 'timed_out'].includes(j.conclusion as string));
        const items: MenuItem[] = [{ label: 'Re-run all jobs', onClick: () => host.rerunDialog?.(run, { failedOnly: false }) }];
        if (failed) items.push({ label: 'Re-run failed jobs', onClick: () => host.rerunDialog?.(run, { failedOnly: true }) });
        host.menu(items, target);
        return;
      }
      case 'cancel-run': if (run) cancelDialog(run); return;
      case 'run-more': {
        if (!run) return;
        const active = AM.isActive(run.status);
        const items: MenuItem[] = [
          { label: 'View workflow file', onClick: () => host.go({ kind: 'run', runId: page.runId, attempt: page.attempt, tab: 'workflow' }) },
          { label: 'Download log archive', disabled: active, onClick: () => { void saveLog({ runId: run.id, attempt: page.attempt || null, suggestedName: `logs_${run.id}` }); } },
        ];
        if (canWrite) items.push({ sep: true });
        if (canWrite && active) items.push({ label: 'Force cancel workflow', danger: true, onClick: () => confirm({ title: 'Force cancel?', body: <p>Force cancel stops the run even past steps that run <code>always()</code>. Use it when Cancel does not stop it.</p>, primaryLabel: 'Force cancel', danger: true, params: { kind: 'force-cancel', runId: run.id } }) });
        if (canWrite && !active) items.push({ label: 'Delete all logs', danger: true, onClick: () => confirm({ title: 'Delete all logs?', body: <p>Every log of this run is deleted on GitHub. This cannot be undone.</p>, primaryLabel: 'Delete all logs', danger: true, params: { kind: 'delete-logs', runId: run.id } }) });
        if (canWrite && !active) items.push({ label: 'Delete workflow run', danger: true, onClick: () => confirm({ title: 'Delete workflow run?', body: <p>Are you sure you want to permanently delete this workflow run? This cannot be undone.</p>, primaryLabel: 'Yes, permanently delete this workflow run', danger: true, params: { kind: 'delete-run', runId: run.id }, after: () => host.back() }) });
        host.menu(items, target);
        return;
      }
      case 'approve-fork':
        if (run) confirm({ title: 'Approve and run', body: <p>This pull request comes from a fork. Approving runs its workflows with this repository's settings: read its changes first.</p>, primaryLabel: 'Approve and run', params: { kind: 'approve-fork', runId: run.id } });
        return;
      case 'review-deployments': if (run && entryData) reviewDialog(run, entryData.pendingDeployments || []); return;
      case 'artifact-download': if (run) void saveArtifact(run.id, target.dataset.name as string); return;
      case 'artifact-delete':
        confirm({ title: `Delete ${target.dataset.name}?`, body: <p>The artifact is deleted on GitHub. This cannot be undone.</p>, primaryLabel: 'Delete artifact', danger: true, params: { kind: 'delete-artifact', artifactId: Number(target.dataset.id) } });
        return;
      case 'open-commit':
        if (repo && /^[0-9a-f]{40}$/.test(target.dataset.sha || '')) host.openWeb(`https://${repo.host}/${repo.owner}/${repo.repo}/commit/${target.dataset.sha}`, (target.dataset.sha as string).slice(0, 7));
        return;
      case 'open-pr':
        if (repo) host.openWeb(`https://${repo.host}/${repo.owner}/${repo.repo}/pull/${encodeURIComponent(target.dataset.number as string)}`, `#${target.dataset.number}`);
        return;
      case 'open-annotation': {
        const rel = target.dataset.path;
        const sha = target.dataset.sha;
        const line = target.dataset.line;
        void (async () => {
          const opened = rel && !rel.startsWith('/') && !rel.split('/').includes('..') ? await actApi('openFileWindow', `${repoPath.replace(/\/$/, '')}/${rel}`) : false;
          if ((opened as unknown) === true) return;
          if (repo && rel) host.openWeb(`https://${repo.host}/${repo.owner}/${repo.repo}/blob/${sha || 'HEAD'}/${rel.split('/').map(encodeURIComponent).join('/')}${line ? `#L${line}` : ''}`, rel);
        })();
        return;
      }
      case 'rerun-job': {
        const job = findJob(store, target.dataset.id as string);
        if (job && run) host.rerunDialog?.(run, { jobId: job.id, jobName: job.name });
        return;
      }
      case 'job-more': {
        const job = page.kind === 'job' ? findJob(store, page.jobId) : null;
        if (!job) return;
        const active = AM.isActive(job.status);
        host.menu([
          { label: store.timestamps ? 'Hide timestamps' : 'Show timestamps', icon: store.timestamps ? MENU_ICONS.check(12) : '', onClick: () => { store.timestamps = !store.timestamps; repaint(); } },
          { label: 'Expand all steps', onClick: () => {
            const open = store.openSteps.get(String(job.id)) || new Set<number>();
            for (const s of job.steps || []) { open.add(s.number); if (s.status === 'completed') void loadStepLog(job.id, s.number); }
            store.openSteps.set(String(job.id), open);
            repaint();
          } },
          { label: 'Collapse all steps', onClick: () => { store.openSteps.set(String(job.id), new Set()); repaint(); } },
          { sep: true },
          { label: 'Download log', disabled: active, onClick: () => { void saveLog({ jobId: job.id, suggestedName: job.name }); } },
          { label: 'Download log archive', disabled: !run || AM.isActive(run.status), onClick: () => { void saveLog({ runId: page.runId, attempt: page.attempt || null, suggestedName: `logs_${page.runId}` }); } },
        ], target);
        return;
      }
      case 'step-toggle': {
        const job = page.kind === 'job' ? findJob(store, page.jobId) : null;
        if (!job) return;
        const n = Number(target.dataset.step);
        const open = store.openSteps.get(String(job.id)) || new Set<number>();
        if (open.has(n)) open.delete(n);
        else {
          open.add(n);
          const step = (job.steps || []).find(s => s.number === n);
          if (step && step.status === 'completed') void loadStepLog(job.id, n);
        }
        store.openSteps.set(String(job.id), open);
        repaint();
        return;
      }
      case 'step-log-retry': {
        if (page.kind !== 'job') return;
        store.stepLogs.delete(`${page.jobId}/${target.dataset.step}`);
        void loadStepLog(page.jobId, Number(target.dataset.step));
        return;
      }
      case 'log-group':
        toggleSet(store.folded, target.dataset.stepKey as string, Number(target.dataset.line));
        repaint();
        return;
      case 'link-view': host.openWeb(target.dataset.url as string, target.dataset.title || 'GitHub'); return;
      case 'link-window': (window as unknown as { api?: { openWebWindow?: (url: string, title: string) => void } }).api?.openWebWindow?.(target.dataset.url as string, target.dataset.title || 'GitHub'); return;
      case 'link-browser': (window as unknown as { api?: { openExternal?: (url: string) => void } }).api?.openExternal?.(target.dataset.url as string); return;
      default:
    }
  };

  // --- The log search ---

  const onSearchText = (text: string) => {
    if (searchTimer.current) clearTimeout(searchTimer.current);
    searchTimer.current = setTimeout(() => { store.logSearch = text; repaint(); }, 200);
  };

  const nextHit = (by: number) => {
    const hits = document.querySelectorAll('#act-steps .act-hit');
    if (!hits.length) return;
    store.logHit = ((store.logHit || 0) + by + hits.length) % hits.length;
    store.current = store.logHit;
    bump();
  };

  const onSearchKey = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') { e.preventDefault(); nextHit(e.shiftKey ? -1 : 1); }
    else if (e.key === 'Escape' && e.currentTarget.value) {
      e.preventDefault();
      e.stopPropagation();
      e.currentTarget.value = '';
      store.logSearch = '';
      repaint();
    }
  };

  // The label under the search counts the marks of the repaint (actUpdateHits); the current one scrolls into view.
  React.useLayoutEffect(() => {
    if (page.kind !== 'job') return;
    const n = document.querySelectorAll('#act-steps .act-hit').length;
    setHitsLabel(searchRef.current?.value ? `${n} result${n === 1 ? '' : 's'}${n ? ' · Enter for the next' : ''}` : '');
    // A repaint wipes the mark of the current hit; Enter puts it on the next one (actNextHit).
    const hits = document.querySelectorAll('#act-steps .act-hit');
    hits.forEach(h => h.classList.remove('is-current'));
    const hit = store.current === null ? null : hits[store.current];
    if (hit) { hit.classList.add('is-current'); hit.scrollIntoView?.({ block: 'center' }); }
  }, [version, page.kind, store]);

  // --- Painting ---

  const now = store.now;
  let content: React.ReactNode;
  if (page.kind === 'run') {
    if (!runEntry || (!runEntry.data && runEntry.loading)) content = <><BackHead title="Workflow run" onBack={host.back} /><Loading text="Reading the workflow run…" /></>;
    else if (!runEntry.data) content = <><BackHead title="Workflow run" onBack={host.back} /><ErrorBlock entry={runEntry} what="The workflow run" onRetry={() => { if (host.retry) host.retry(); else void loadRun(page.runId, page.attempt, true); }} /></>;
    else content = <RunPage answer={runEntry.data} tab={page.tab || 'summary'} canWrite={canWrite} now={now} graphOpen={store.graphOpen} zoom={store.zoom} onAct={onAct} />;
  } else {
    const jobEntry = store.jobs.get(String(page.jobId));
    if (!jobEntry || (!jobEntry.data && jobEntry.loading)) content = <><BackHead title="Job" onBack={host.back} /><Loading text="Reading the job…" /></>;
    else if (!jobEntry.data) content = <><BackHead title="Job" onBack={host.back} /><ErrorBlock entry={jobEntry} what="The job" onRetry={() => { if (host.retry) host.retry(); else void loadJob(page.jobId, true); }} /></>;
    else {
      const job = jobEntry.data.job;
      content = (
        <JobPage
          job={job} run={run} canWrite={canWrite} now={now} onAct={onAct}
          open={store.openSteps.get(String(job.id)) || new Set()} logs={store.stepLogs} folded={store.folded}
          timestamps={store.timestamps} search={store.logSearch}
          jobAnnotations={jobEntry.data.annotations || []} searchRef={searchRef} onSearchText={onSearchText} onSearchKey={onSearchKey} hitsLabel={hitsLabel}
        />
      );
    }
  }

  return (
    <>
      {content}
      {dialog ? (
        <ConfirmDialog
          key={dialog.key} ref={dialogHandle} title={dialog.title} primaryLabel={dialog.primaryLabel} cancelLabel={dialog.cancelLabel} danger={dialog.danger}
          focusSelector={dialog.focusSelector} onCancel={() => setDialog(null)} onSubmit={el => submitDialog(dialog, el)}
        >
          {dialog.body}
        </ConfirmDialog>
      ) : null}
    </>
  );
}


