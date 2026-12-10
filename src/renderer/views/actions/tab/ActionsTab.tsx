// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The project Actions tab in React: what project-actions-view.js draws into
// the Git tab's body (renderProjectActionsTab): the repository picker, the
// header, the notice, the sidebar of workflows and Management, and the page
// beside it (the runs list with its filters and pages, a workflow's head, a
// workflow file), with the states of gh missing, not signed in, no workflows
// and errors. Same DOM, classes, text, timers and window.api calls as the
// legacy view: its goldens (testing/golden/r8/__goldens__/tab-*.json) pin it.
// The run, job and Management pages are other components: `renderPage` draws
// them into the page area, `hooks.load` reads them.
import * as React from 'react';
import * as AM from '../../../../../shared/src/actions-model';
import { editor, editorAvailable } from '../../../editor/factories';
import { pageDeps } from '../page-deps';
import { ACT_ICONS, PICONS } from './icons';
import { useGlobalEvent } from '../../sidebar/owner-document';
import { ACT_SIDE_SHOWN, ActionsTabController, actWorkflow, actRunsKey, actRepoData } from './controller';
import type { PageHooks } from './controller';
import { actOpenFilterMenu, actRunMenu, actWorkflowMenu, actDispatchDialog, actEditNow, actOpenWeb, actOpenGitHubPage } from './dialogs';
import type { DispatchForm, Entry, Page, Project, RepoData, Repository, Run, RunsAnswer, Workflow, WorkflowFile } from './types';

type Icon = (size?: number) => React.ReactElement;

const plural = (n: number, word: string): string => `${n} ${n === 1 ? word : `${word}s`}`;

function relative(iso: string | null | undefined, now: Date): string {
  return pageDeps.prRelative(iso, now);
}

// --- Pieces ---

/** A state's icon, coloured by its bucket, with its words for a screen reader. */
export function StateIcon({ state, size = 14 }: { state: AM.RunStateInfo | null; size?: number }): React.ReactElement {
  const s = state || { bucket: 'queued' as const, label: '', a11y: '' };
  const icons = ACT_ICONS as Record<string, Icon>;
  const icon = icons[s.bucket] || icons.queued;
  return <span className={`act-state act-state--${s.bucket}`} title={s.label} role="img" aria-label={s.a11y || s.label}>{icon(size)}</span>;
}

export function Loading({ text }: { text: string }): React.ReactElement {
  return <div className="git-loading act-loading"><span className="git-loading-dot"></span>{text}</div>;
}

const ERROR_TITLES: Record<string, string> = {
  'gh-missing': 'The GitHub CLI is needed',
  'gh-auth': 'Sign in to GitHub',
  'no-github-remote': 'No GitHub remote',
  'not-found': 'Not found on GitHub',
  'rate-limited': 'GitHub needs a pause',
};

export function ErrorBlock({ entry, what = 'GitHub Actions', onRetry }: { entry: Pick<Entry<unknown>, 'error' | 'errorCode'>; what?: string; onRetry?: () => void }): React.ReactElement {
  const title = (entry.errorCode && ERROR_TITLES[entry.errorCode]) || `${what} could not be read`;
  const text = entry.errorCode === 'no-github-remote'
    ? 'GitHub Actions is shown for repositories on GitHub, and this one has no GitHub remote.'
    : entry.error;
  return (
    <div className="git-empty-state act-empty">
      <div className="git-empty-title">{title}</div>
      <div>{text || ''}</div>
      <button type="button" className="ws-btn ws-btn--sm" data-act="retry" onClick={onRetry}>Try again</button>
    </div>
  );
}

function NavItem({ attrs, label, on, extra, icon }: { attrs: Record<string, string>; label: React.ReactNode; on: boolean; extra?: React.ReactNode; icon?: React.ReactNode }): React.ReactElement {
  return (
    <button type="button" className={`act-nav-item${on ? ' is-on' : ''}`} {...attrs} aria-current={on ? 'page' : undefined}>
      {icon}<span className="act-nav-label">{label}</span>{extra}
    </button>
  );
}

// --- The repository tabs (git-repo-tabs.js: gitRepoTabsHtml without checkboxes) ---

const baseName = (p: string): string => {
  const parts = String(p || '').split(/[\\/]/).filter(Boolean);
  return parts[parts.length - 1] || p;
};

function RepoPicker({ repos, active, onOnly }: { repos: Repository[]; active: Repository; onOnly: (repo: Repository) => void }): React.ReactElement | null {
  if (repos.length <= 1) return null;
  return (
    <div className="gg-repo-picker" role="tablist" aria-label="Repositories">
      {repos.map((repo, index) => {
        const label = repo.label || baseName(repo.path) || repo.path;
        const on = repo.path === active.path;
        return (
          <div key={repo.path} className={`gg-repo-option${on ? ' active primary' : ''}`} data-index={index}>
            <button type="button" className="gg-repo-name" data-index={index} role="tab" aria-selected={on} title={repo.title || repo.path} onClick={() => onOnly(repo)}>{label}</button>
          </div>
        );
      })}
    </div>
  );
}

// --- The sidebar ---

export function Sidebar({ data }: { data: RepoData }): React.ReactElement {
  const page = data.page;
  const list = data.workflows.data?.workflows || [];
  const shown = data.sideAll ? list : list.slice(0, ACT_SIDE_SHOWN);
  const external = ACT_ICONS.globe(11);
  const ext = (icon: React.ReactNode): React.ReactNode => <span className="act-nav-ext">{icon}</span>;
  return (
    <>
      <div className="act-side-section">
        <NavItem attrs={{ 'data-act': 'nav-all' }} label="All workflows" on={page.kind === 'runs' && !page.workflowId} icon={ACT_ICONS.workflow(13)} />
      </div>
      <div className="act-side-section">
        <div className="act-side-head">Workflows</div>
        {shown.length ? shown.map((w) => {
          const off = AM.workflowStateText(w.state);
          return (
            <NavItem key={w.id} attrs={{ 'data-act': 'nav-workflow', 'data-id': String(w.id), title: w.dynamic ? `${w.name} (run by GitHub)` : w.path }} label={w.name}
              on={page.kind === 'runs' && String(page.workflowId) === String(w.id)}
              extra={off ? <span className="act-nav-tag">{off.startsWith('Disabled') ? 'Disabled' : off}</span> : ''} />
          );
        }) : (data.workflows.loading ? <div className="act-side-note">Reading…</div> : <div className="act-side-note">No workflows</div>)}
        {list.length > shown.length ? <button type="button" className="act-nav-more" data-act="nav-more">Show more workflows…</button> : null}
      </div>
      <div className="act-side-section">
        <div className="act-side-head">Management</div>
        <NavItem attrs={{ 'data-act': 'nav-caches' }} label="Caches" on={page.kind === 'caches'} icon={ACT_ICONS.database(13)} />
        <NavItem attrs={{ 'data-act': 'nav-deployments' }} label="Deployments" on={page.kind === 'deployments'} icon={ACT_ICONS.rocket(13)} />
        <NavItem attrs={{ 'data-act': 'nav-runners' }} label="Runners" on={page.kind === 'runners'} icon={ACT_ICONS.server(13)} />
        <NavItem attrs={{ 'data-act': 'nav-github', 'data-page': 'attestations', title: 'Opens GitHub\'s page in the app' }} label="Attestations" on={false} extra={ext(external)} icon={ACT_ICONS.shield(13)} />
        <NavItem attrs={{ 'data-act': 'nav-github', 'data-page': 'usageMetrics', title: 'Opens GitHub\'s page in the app' }} label="Usage metrics" on={false} extra={ext(external)} icon={ACT_ICONS.chart(13)} />
        <NavItem attrs={{ 'data-act': 'nav-github', 'data-page': 'performanceMetrics', title: 'Opens GitHub\'s page in the app' }} label="Performance metrics" on={false} extra={ext(external)} icon={ACT_ICONS.gauge(13)} />
        {data.workflows.data?.lockfile ? <NavItem attrs={{ 'data-act': 'nav-lockfile', title: 'Opens .github/workflows/actions.lock' }} label="Lockfile" on={false} extra={ext(ACT_ICONS.file(11))} icon={ACT_ICONS.lock(13)} /> : null}
      </div>
    </>
  );
}

/** The sidebar of a run's pages: back, Summary, the jobs, Run details. */
function RunSidebar({ data, page }: { data: RepoData; page: Page }): React.ReactElement {
  const key = page.kind === 'run' || page.kind === 'job' ? `run:${page.runId}@${page.attempt || ''}` : '';
  const entry = data.extra.get(key) as Entry<{ run: Run & { workflow: string }; jobs: { id: number; name: string; status: string | null; conclusion: string | null }[] }> | undefined;
  const run = entry?.data?.run;
  const jobs = entry?.data?.jobs || [];
  const tab = page.kind === 'run' ? (page.tab || 'summary') : null;
  return (
    <>
      <div className="act-side-section">
        <button type="button" className="act-back" data-act="back">{PICONS.back(12)}<span>{run ? run.workflow : 'Back'}</span></button>
        <NavItem attrs={{ 'data-act': 'run-tab', 'data-tab': 'summary' }} label="Summary" on={tab === 'summary'} icon={ACT_ICONS.workflow(13)} />
      </div>
      <div className="act-side-section">
        <div className="act-side-head">Jobs</div>
        {jobs.length ? jobs.map(job => (
          <NavItem key={job.id} attrs={{ 'data-act': 'open-job', 'data-id': String(job.id), title: job.name }} label={job.name}
            on={page.kind === 'job' && String(page.jobId) === String(job.id)} icon={<StateIcon state={AM.runState(job.status, job.conclusion)} size={13} />} />
        )) : <div className="act-side-note">{entry?.loading ? 'Reading…' : 'No jobs'}</div>}
      </div>
      <div className="act-side-section">
        <div className="act-side-head">Run details</div>
        <NavItem attrs={{ 'data-act': 'run-tab', 'data-tab': 'usage' }} label="Usage" on={tab === 'usage'} icon={ACT_ICONS.timer(13)} />
        <NavItem attrs={{ 'data-act': 'run-tab', 'data-tab': 'workflow' }} label="Workflow file" on={tab === 'workflow'} icon={ACT_ICONS.file(13)} />
      </div>
    </>
  );
}

// --- The runs' page ---

/** What the list says under the filters: "123 workflow runs", or "4 workflow run results" with a filter. */
export function countText(data: RepoData, entry: Entry<RunsAnswer> | undefined): string {
  const total = entry?.data?.total || 0;
  const parsed = AM.parseQuery(data.query) as Record<string, string | undefined>;
  const filtered = Object.keys(parsed).some(k => k !== 'text' && parsed[k]) || !!parsed.text;
  const count = total > 2500 ? '2,500+' : total.toLocaleString('en-US');
  if (parsed.text) {
    const shown = (entry?.data?.runs || []).filter(run => AM.matchesText(run, parsed.text as string)).length;
    return `${shown} of this page's ${plural((entry?.data?.runs || []).length, 'run')} match "${parsed.text}"`;
  }
  return filtered ? `${count} workflow run result${total === 1 ? '' : 's'}` : `${count} workflow run${total === 1 ? '' : 's'}`;
}

export function runMetaText(run: Run): string {
  return `${run.workflow} #${run.number}: ${AM.triggerText(run)}`;
}

function durationText(run: Run, now: number): string {
  const state = AM.runState(run.status, run.conclusion);
  if (state.bucket === 'queued' || state.bucket === 'waiting') return state.label;
  const text = AM.formatDuration(AM.runDuration(run, now));
  return state.bucket === 'running' ? (text ? `${text}…` : 'In progress') : text;
}

export function RunRow({ run, now }: { run: Run; now: Date }): React.ReactElement {
  const state = AM.runState(run.status, run.conclusion);
  const branch = run.branch && run.event !== 'merge_group'
    ? <span className="act-branch" title={run.headRepository && run.fromFork ? `${run.headRepository}:${run.branch}` : run.branch}>{run.fromFork && run.headRepository ? `${run.headRepository.split('/')[0]}:${run.branch}` : run.branch}</span>
    : null;
  return (
    <div className="act-run" role="listitem" data-act="open-run" data-id={String(run.id)} tabIndex={0} aria-label={`${state.a11y}: ${run.title}`}>
      <StateIcon state={state} size={15} />
      <div className="act-run-text">
        <div className="act-run-title">{run.title || run.workflow}</div>
        <div className="act-run-meta">{runMetaText(run)}</div>
      </div>
      <div className="act-run-branch">{branch}</div>
      <div className="act-run-when">
        <span title={run.createdAt || ''}>{ACT_ICONS.calendar(11)}{relative(run.createdAt, now)}</span>
        <span>{ACT_ICONS.timer(11)}{durationText(run, now.getTime())}</span>
      </div>
      <button type="button" className="ws-btn ws-btn--sm ws-btn--icon act-run-more" data-act="run-menu" data-id={String(run.id)} title={`More actions for workflow run ${run.number}`} aria-label={`More actions for workflow run ${run.number}`}>{PICONS.dots(13)}</button>
    </div>
  );
}

export function RunsList({ data, entry }: { data: RepoData; entry: Entry<RunsAnswer> | undefined }): React.ReactElement {
  if (!entry || (!entry.data && entry.loading)) return <Loading text="Reading workflow runs…" />;
  if (!entry.data && entry.error) return <ErrorBlock entry={entry} what="The workflow runs" />;
  const now = new Date();
  const answer = entry.data || { runs: [], total: 0 };
  const parsed = AM.parseQuery(data.query);
  const runs = (answer.runs || []).filter(run => AM.matchesText(run, parsed.text));
  const pages = Math.max(1, Math.ceil(Math.min(answer.total || 0, 1000 * 25) / 25));
  const filtered = data.query.trim();
  const head = (
    <div className="act-count">
      <span>{countText(data, entry)}</span>
      {filtered ? <button type="button" className="act-link" data-act="clear-filter">Clear filter</button> : null}
      <span className="act-auto" title="The list reads GitHub again every 30 seconds while it is on screen">Auto-refresh: 30s</span>
    </div>
  );
  if (answer.notice) return <>{head}<div className="act-empty-list">{answer.notice}</div></>;
  if (!runs.length) return <>{head}<div className="act-empty-list">{filtered ? 'No results matched your search.' : 'There are no workflow runs yet.'}</div></>;
  return (
    <>
      {head}
      <div className="act-runs" role="list">{runs.map(run => <RunRow key={run.id} run={run} now={now} />)}</div>
      {pages > 1 ? (
        <div className="act-pager">
          <button type="button" className="ws-btn ws-btn--sm" data-act="page-prev" disabled={data.pageNo <= 1}>Previous</button>
          <span>Page {data.pageNo} of {pages > 999 ? '1000+' : pages}</span>
          <button type="button" className="ws-btn ws-btn--sm" data-act="page-next" disabled={data.pageNo >= pages}>Next</button>
        </div>
      ) : null}
    </>
  );
}

const FILTER_KEYS: [string, string][] = [['workflow', 'Workflow'], ['event', 'Event'], ['is', 'Status'], ['branch', 'Branch'], ['actor', 'Actor']];

/** The search box's text becomes the query: read the runs again when it changed. */
function applyQuery(controller: ActionsTabController, input: HTMLInputElement): void {
  const current = controller.current();
  if (!current || current.data.query === input.value) return;
  current.data.query = input.value;
  current.data.pageNo = 1;
  void controller.loadRuns();
}

function Filters({ controller, data, workflowPage, epoch }: { controller: ActionsTabController; data: RepoData; workflowPage: boolean; epoch: number }): React.ReactElement {
  const parsed = AM.parseQuery(data.query) as Record<string, string | undefined>;
  // The input's "search" event (the clear button of a search field) has no React prop.
  const wire = React.useCallback((input: HTMLInputElement | null) => {
    if (!input) return undefined;
    const onSearch = () => applyQuery(controller, input);
    input.addEventListener('search', onSearch);
    return () => input.removeEventListener('search', onSearch);
  }, [controller]);
  return (
    <div className="act-filters">
      <label className="pr-search act-search" title="GitHub's qualifiers: workflow:, event:, is:, branch:, actor:, created:. Other words look through the runs of the page shown.">
        {PICONS.search(12)}
        <input key={epoch} type="search" id="act-query" placeholder="Filter workflow runs" autoComplete="off" spellCheck={false} aria-label="Filter workflow runs" defaultValue={data.query} ref={wire}
          onKeyDown={(e) => {
            const input = e.currentTarget;
            if (e.key === 'Enter') { e.preventDefault(); applyQuery(controller, input); } else if (e.key === 'Escape' && input.value) { e.preventDefault(); e.stopPropagation(); input.value = ''; applyQuery(controller, input); }
          }}
          onBlur={(e) => applyQuery(controller, e.currentTarget)} />
      </label>
      <div key={epoch} className="act-filter-menus">
        {FILTER_KEYS.filter(([key]) => !(key === 'workflow' && workflowPage)).map(([key, label]) => (
          <button key={key} type="button" className={`ws-btn ws-btn--sm pr-filter-btn${parsed[key] ? ' is-on' : ''}`} data-act="filter-menu" data-key={key} aria-haspopup="true">
            {parsed[key] ? `${label}: ${parsed[key]}` : label}{PICONS.chevronDown(10)}
          </button>
        ))}
      </div>
    </div>
  );
}

export function WorkflowHead({ data, workflow, form }: { data: RepoData; workflow: Workflow; form: Entry<DispatchForm> | undefined }): React.ReactElement {
  const canWrite = !!data.repo?.canWrite;
  const off = AM.workflowStateText(workflow.state);
  // GitHub offers it while the workflow is enabled, to those who may run it.
  const runnable = !!(form?.data?.available && canWrite && workflow.state === 'active');
  const runButton = (
    <button type="button" className="ws-btn ws-btn--sm ws-btn--primary" data-act="dispatch" title="Run this workflow by hand (workflow_dispatch)">{ACT_ICONS.play(11)}<span>Run workflow</span>{PICONS.chevronDown(10)}</button>
  );
  const schedule = form?.data?.schedule || [];
  const words = workflow.state === 'disabled_inactivity'
    ? 'This scheduled workflow is disabled because there hasn\'t been activity in this repository for at least 60 days.'
    : workflow.state === 'disabled_fork' ? 'Workflows are disabled in this fork.' : 'This workflow was disabled manually.';
  return (
    <>
      <div className="act-page-head">
        <div className="act-page-title">
          <h2>{workflow.name}</h2>
          {workflow.dynamic ? <span className="act-subtle">Run by GitHub</span> : <button type="button" className="act-link" data-act="view-workflow-file" title={workflow.path}>{workflow.file}</button>}
        </div>
        <div className="act-page-actions">
          <button type="button" className="ws-btn ws-btn--sm ws-btn--icon" data-act="workflow-menu" title="Workflow options" aria-label="Workflow options">{PICONS.dots(13)}</button>
        </div>
      </div>
      {off && workflow.state !== 'active' ? (
        <div className="act-banner act-banner--warn"><span>{words}</span>{canWrite ? <button type="button" className="ws-btn ws-btn--sm" data-act="enable">Enable workflow</button> : null}</div>
      ) : null}
      {runnable ? <div className="act-banner"><span>This workflow has a <code>workflow_dispatch</code> event trigger.</span>{runButton}</div> : null}
      {schedule.length ? (
        <div className="act-banner act-banner--quiet"><span>Runs on a schedule: {schedule.map((s, i) => (
          <React.Fragment key={i}>{i ? ', ' : ''}<code>{s.cron}</code>{s.timezone ? ` (${s.timezone})` : ''}</React.Fragment>
        ))}</span></div>
      ) : null}
    </>
  );
}

function RunsPage({ controller, data }: { controller: ActionsTabController; data: RepoData }): React.ReactElement {
  const page = data.page as Extract<Page, { kind: 'runs' }>;
  const workflow = page.workflowId ? actWorkflow(data, page.workflowId) : null;
  const entry = data.runs.get(actRunsKey(data));
  return (
    <>
      {workflow ? <WorkflowHead data={data} workflow={workflow} form={data.dispatch.get(`${workflow.id}@`)} /> : (
        <div className="act-page-head"><div className="act-page-title"><h2>All workflows</h2><span className="act-subtle">Showing runs from all workflows</span></div></div>
      )}
      <Filters controller={controller} data={data} workflowPage={!!page.workflowId} epoch={controller.epoch} />
      <div id="act-runs-list"><RunsList data={data} entry={entry} /></div>
    </>
  );
}

// --- A workflow file at a branch ---

export function YamlViewer({ text, filePath }: { text: string; filePath: string }): React.ReactElement {
  // The editor bundle is the main window's: a window without it shows the plain text.
  const hasViewer = editorAvailable();
  const slot = React.useRef<HTMLDivElement>(null);
  React.useEffect(() => {
    if (!hasViewer || !slot.current) return;
    slot.current.replaceChildren();
    editor.createReadOnlyViewer(slot.current, text, filePath.split('/').pop() || 'workflow.yml');
  }, [hasViewer, text, filePath]);
  return <div className="act-yaml" id="act-yaml" ref={slot}>{hasViewer ? null : <pre>{text}</pre>}</div>;
}

function FilePage({ data }: { data: RepoData }): React.ReactElement {
  const page = data.page as Extract<Page, { kind: 'file' }>;
  const entry: Entry<WorkflowFile> | undefined = data.files.get(`${page.path}@${page.ref}`);
  const head = (
    <div className="act-page-head"><div className="act-page-title"><button type="button" className="act-back act-back--inline" data-act="back">{PICONS.back(12)}</button><h2>{page.path}</h2><span className="act-subtle">at {page.ref}</span></div></div>
  );
  if (!entry || (!entry.data && entry.loading)) return <>{head}<Loading text="Reading the workflow file…" /></>;
  if (entry.error && !entry.data) return <>{head}<ErrorBlock entry={entry} what="The workflow file" /></>;
  const file = entry.data as WorkflowFile;
  return (
    <>
      {head}
      {file.error ? <div className="act-banner act-banner--warn"><span>{file.error}</span></div> : null}
      <YamlViewer text={file.text || ''} filePath={page.path} />
    </>
  );
}

// --- The tab ---

export interface ActionsTabProps {
  project: Project;
  /** How the other pages (a run, a job, Management) are read. */
  hooks?: PageHooks;
  /** Draws the run, job and Management pages into the page area. */
  renderPage?: (controller: ActionsTabController, data: RepoData) => React.ReactNode;
  /** Gives the controller to the caller (the island, tests). */
  controllerRef?: React.MutableRefObject<ActionsTabController | null>;
  /** Whether the tab is the one on screen (actActiveBody): the polling reads only then. */
  isActive?: () => boolean;
}

export function ActionsTab({ project, hooks, renderPage, controllerRef, isActive }: ActionsTabProps): React.ReactElement {
  const [controller] = React.useState(() => new ActionsTabController(project));
  if (hooks) controller.hooks = hooks;
  if (isActive) controller.isActive = isActive;
  if (controllerRef) controllerRef.current = controller;
  React.useSyncExternalStore(controller.subscribe, controller.getVersion);
  React.useEffect(() => {
    controller.start();
    return () => { controller.release(); };
  }, [controller]);
  // The window (or the sidebar's, while detached) coming back to the front refreshes the runs.
  useGlobalEvent('window', 'focus', () => { controller.onWindowFocus(); });

  const dialog = controller.dialog;
  return (
    <>
      <TabContent controller={controller} renderPage={renderPage} />
      {dialog ? <React.Fragment key={dialog.key}>{dialog.node}</React.Fragment> : null}
    </>
  );
}

function TabContent({ controller, renderPage }: { controller: ActionsTabController; renderPage?: ActionsTabProps['renderPage'] }): React.ReactElement {
  const state = controller.state;
  if (!controller.ready) return <div className="git-loading"><span className="git-loading-dot"></span>Reading repositories…</div>;
  const repos = state.repositories || [];
  if (!repos.length) {
    return <div className="git-empty-state"><div className="git-empty-title">No folders attached</div><div>Attach a repository to this project to see its GitHub Actions here.</div></div>;
  }
  const repo = controller.selectedRepo() as Repository;
  const onOnly = (picked: Repository) => {
    if (state.selectedRepo === picked.path) return;
    state.selectedRepo = picked.path;
    state.notice = null;
    controller.paint();
    controller.ensureLoaded();
  };
  const picker = <RepoPicker repos={repos} active={repo} onOnly={onOnly} />;
  if (repo.git === false) {
    return <div className="git-tab-shell act-shell">{picker}<div className="git-empty-state"><div className="git-empty-title">Not a Git repository</div><div>{repo.path}</div></div></div>;
  }
  return <Shell controller={controller} repo={repo} picker={picker} renderPage={renderPage} />;
}

function Shell({ controller, repo, picker, renderPage }: { controller: ActionsTabController; repo: Repository; picker: React.ReactNode; renderPage?: ActionsTabProps['renderPage'] }): React.ReactElement {
  const state = controller.state;
  const data = controller.repoData(repo.path);
  const page = data.page;
  const remotes = data.remotes || [];
  const remoteCurrent = data.remote || remotes[0]?.name;
  const notice = state.notice;
  const onClick = (e: React.MouseEvent) => handleClick(controller, e);
  const changeRemote = (value: string) => {
    const fresh = actRepoDataLike(value, data);
    state.repos.set(repo.path, fresh);
    pageDeps.prSaveRemote(controller.project.id, repo.path, value);
    controller.repaint();
    void controller.loadWorkflows(repo.path);
    controller.loadPage();
  };
  let main: React.ReactNode;
  if (controller.mainError) main = <ErrorBlock entry={controller.mainError} />;
  else if (page.kind === 'runs') main = <RunsPage controller={controller} data={data} />;
  else if (page.kind === 'file') main = <FilePage data={data} />;
  else main = renderPage ? renderPage(controller, data) : null;
  // The run, job and Management pages handle their own clicks (the legacy actOnRunClick, actOnManageClick, "←" and "Try again" too).
  const ownClicks = !controller.mainError && page.kind !== 'runs' && page.kind !== 'file';
  return (
    <div className="git-tab-shell act-shell">
      {picker}
      <div className="git-tab-top">
        <div className="pr-heading"><div className="git-tab-title">Actions</div><div className="git-tab-path" id="act-summary" title={repo.path}>{controller.summary}</div></div>
        <div className="pr-top-actions">
          <span id="act-remote-slot">{remotes.length >= 2 ? (
            <select key={remoteCurrent} className="ws-select pr-remote" id="act-remote" title="Whose workflows are shown" aria-label="Remote" defaultValue={remoteCurrent} onChange={e => changeRemote(e.currentTarget.value)}>
              {remotes.map(r => <option key={r.name} value={r.name}>{`${r.name} · ${r.slug}`}</option>)}
            </select>
          ) : null}</span>
          <button type="button" className="ws-btn ws-btn--sm act-side-toggle" id="act-side-toggle" aria-expanded={controller.sideDom} title="Workflows and Management"
            onClick={() => { state.sideOpen = !state.sideOpen; controller.sideDom = state.sideOpen; controller.bump(); }}>{ACT_ICONS.menu(13)}<span>Menu</span></button>
          <button type="button" className="ws-btn ws-btn--sm ws-btn--icon" id="act-refresh" title="Refresh" onClick={() => controller.refresh({ notice: true })}>{PICONS.refresh(13)}</button>
        </div>
      </div>
      <div id="act-notice">{notice ? (
        <div className={`wt-notice wt-notice--${notice.kind}`} role="status">
          {notice.kind === 'busy' ? <span className="git-loading-dot"></span> : null}
          <span className="wt-notice-text">{notice.text}</span>
          {notice.kind === 'busy' ? null : <button type="button" className="wt-notice-close" title="Dismiss" aria-label="Dismiss" onClick={() => controller.setNotice(null)}>{PICONS.x(10)}</button>}
        </div>
      ) : null}</div>
      <div className={`act-layout${controller.sideDom ? ' is-side-open' : ''}`} id="act-layout">
        <nav className="act-side" id="act-side" aria-label="Actions" onClick={onClick}>
          {page.kind === 'run' || page.kind === 'job' ? <RunSidebar data={data} page={page} /> : <Sidebar data={data} />}
        </nav>
        <section className="act-main" id="act-main" onClick={ownClicks ? undefined : onClick}>{main}</section>
      </div>
    </div>
  );
}

function actRepoDataLike(remote: string, old: RepoData): RepoData {
  const fresh = actRepoData(remote);
  fresh.remotes = old.remotes;
  return fresh;
}

/** actOnClick: the clicks of the sidebar and the page area, by their data-act. */
export function handleClick(controller: ActionsTabController, e: React.MouseEvent): void {
  const target = (e.target as Element).closest<HTMLElement>('[data-act]');
  if (!target || (target as HTMLButtonElement).disabled) return;
  const current = controller.current();
  if (!current) return;
  const { repo, data } = current;
  const act = target.dataset.act;
  const id = target.dataset.id;
  switch (act) {
    case 'nav-all': data.query = ''; controller.go({ kind: 'runs', workflowId: null }); return;
    case 'nav-workflow': data.query = ''; controller.go({ kind: 'runs', workflowId: Number(id) }); return;
    case 'nav-more': data.sideAll = true; controller.bump(); return;
    case 'nav-caches': controller.go({ kind: 'caches' }); return;
    case 'nav-runners': controller.go({ kind: 'runners' }); return;
    case 'nav-deployments': controller.go({ kind: 'deployments' }); return;
    case 'nav-github': actOpenGitHubPage(data, target.dataset.page as string); return;
    case 'nav-lockfile':
      if (data.repo) actOpenWeb(`https://${data.repo.host}/${data.repo.owner}/${data.repo.repo}/blob/${encodeURIComponent(data.repo.defaultBranch || 'HEAD')}/.github/workflows/actions.lock`, 'actions.lock');
      return;
    case 'back': controller.back(); return;
    case 'retry': controller.refresh(); return;
    case 'open-run':
      if ((e.target as Element).closest('[data-act="run-menu"]')) return;
      controller.go({ kind: 'run', runId: Number(id), attempt: null, tab: 'summary' });
      return;
    case 'run-menu': {
      e.stopPropagation();
      const found = findRun(data, id);
      if (found) actRunMenu(controller, target, found);
      return;
    }
    case 'clear-filter': data.query = ''; data.pageNo = 1; controller.paintMain({ force: true }); void controller.loadRuns(); return;
    case 'page-prev': data.pageNo = Math.max(1, data.pageNo - 1); data.page = { ...data.page, pageNo: data.pageNo } as Page; void controller.loadRuns(); return;
    case 'page-next': data.pageNo += 1; data.page = { ...data.page, pageNo: data.pageNo } as Page; void controller.loadRuns(); return;
    case 'filter-menu': void actOpenFilterMenu(controller, target, target.dataset.key as string); return;
    case 'dispatch': actDispatchDialog(controller, actWorkflow(data, data.page.kind === 'runs' ? data.page.workflowId : null)); return;
    case 'workflow-menu': actWorkflowMenu(controller, target, actWorkflow(data, data.page.kind === 'runs' ? data.page.workflowId : null)); return;
    case 'enable': {
      const workflowId = data.page.kind === 'runs' ? data.page.workflowId : null;
      void actEditNow(controller, { kind: 'enable', workflowId: Number(workflowId) }, () => controller.workflowChanged(repo.path, workflowId));
      return;
    }
    case 'view-workflow-file': {
      const workflow = actWorkflow(data, data.page.kind === 'runs' ? data.page.workflowId : null);
      if (workflow && !workflow.dynamic) controller.go({ kind: 'file', path: workflow.path, ref: data.repo?.defaultBranch || 'HEAD' });
      return;
    }
    default:
      // Other pages' own actions (a run, Management): their component handles them.
      controller.hooks.click?.(controller, target, e);
  }
}

function findRun(data: RepoData, id: string | undefined): Run | null {
  for (const entry of data.runs.values()) {
    const run = (entry.data?.runs || []).find(r => String(r.id) === String(id));
    if (run) return run;
  }
  for (const entry of data.extra.values()) {
    const run = (entry as Entry<{ run?: Run }>).data?.run;
    if (run && String(run.id) === String(id)) return run;
  }
  return null;
}
