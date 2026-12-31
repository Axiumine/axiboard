// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Actions tab as one view: ActionsTab (the shell, the sidebar, the runs
// list, a workflow file) with the run and job pages (RunView) and the
// Management pages (ManageView) in its page area, as project-actions-view.js,
// actions-run-view.js and actions-manage-view.js worked together: one
// repository data per repository (the run pages' store, the Management pages'
// readings and the entries the sidebar and the polling read live in its
// `extra`), one notice line, one polling loop, one stack of pages.
import * as React from 'react';
import type { ReactElement } from 'react';
import * as AM from '../../../../shared/src/actions-model';
import { pageDeps } from './page-deps';
import { ActionsTab, ErrorBlock, Loading, YamlViewer } from './tab/ActionsTab';
import type { ActionsTabProps } from './tab/ActionsTab';
import type { ActionsTabController, PageHooks } from './tab/controller';
import { actOpenGitHubPage, actOpenWeb, actRerunDialog } from './tab/dialogs';
import type { Entry, Page, Project, RepoData, WorkflowFile } from './tab/types';
import { wasRunRead } from './tab/wanted-run';
import { ManageController } from './manage/controller';
import { ManageView } from './manage/ManageView';
import type { ManageHost, ManagePage } from './manage/types';
import { RunView } from './run/RunView';
import type { JobInfo, RunAnswer, RunHost, RunPageRef } from './run/types';
import { isRunKey, kept } from './kept';
import { optionalApi } from '../../state/optional-api';

const MANAGE_PAGES: ReadonlySet<string> = new Set<ManagePage>(['caches', 'runners', 'pending', 'deployments']);
const isManagePage = (kind: string): kind is ManagePage => MANAGE_PAGES.has(kind);

const runKey = (runId: number | string, attempt: number | null | undefined): string => `${runId}@${attempt || ''}`;

function repoPathOf(controller: ActionsTabController): string {
  return controller.current()?.repo.path || '';
}

function openCommit(data: RepoData, sha: string | undefined): void {
  if (data.repo && sha && /^[0-9a-f]{40}$/.test(sha)) actOpenWeb(`https://${data.repo.host}/${data.repo.owner}/${data.repo.repo}/commit/${sha}`, sha.slice(0, 7));
}

/** actEnsureFile: the workflow file at a run's commit, read unless it is being read or was read. */
function ensureFile(controller: ActionsTabController, data: RepoData, filePath: string, ref: string): void {
  const entry = data.files.get(`${filePath}@${ref}`);
  if (entry && (entry.loading || entry.data)) return;
  void controller.loadFile(filePath, ref);
}

/** The run's entry the sidebar, the polling and the menus read (actRunKey in data.run). */
function runEntry(data: RepoData, page: Extract<Page, { kind: 'run' | 'job' }>) {
  return kept(data.extra, `run:${runKey(page.runId, page.attempt)}`);
}

/** The sidebar's Summary, Usage and Workflow file (actOnRunClick "run-tab"): the page changes in place, without a step on the stack. */
function runTab(controller: ActionsTabController, data: RepoData, tab: string): void {
  const page = data.page;
  if (page.kind !== 'run' && page.kind !== 'job') return;
  data.page = { kind: 'run', runId: page.runId, attempt: page.attempt, tab };
  controller.repaint();
  const entry = runEntry(data, data.page);
  const run = entry?.data?.run;
  if (tab === 'workflow' && run && !entry.data?.workflow?.dynamic) ensureFile(controller, data, run.path, run.sha);
}

/** actFindJob: a job by its id, from the jobs read or the runs' job lists. */
function findJob(data: RepoData, jobId: string | undefined): JobInfo | null {
  const read = kept(data.extra, `job:${jobId}`)?.data?.job;
  if (read) return read;
  for (const key of data.extra.keys()) {
    if (!isRunKey(key)) continue;
    const job = (kept(data.extra, key)?.data?.jobs || []).find((j) => String(j.id) === String(jobId));
    if (job) return job;
  }
  return null;
}

// --- The Management pages ---

function manageController(controller: ActionsTabController, data: RepoData): ManageController {
  let manage = kept(data.extra, 'manage');
  if (manage) return manage;
  const host: ManageHost = {
    projectId: controller.project.id,
    repoPath: repoPathOf(controller),
    remote: () => data.remote,
    canWrite: () => !!data.repo?.canWrite,
    setNotice: (notice) => controller.setNotice(notice),
    setRate: (rate) => {
      data.rate = rate;
    },
    loaded: () => controller.schedule(),
    setDialogOpen: (open) => {
      controller.state.dialogOpen = open;
    },
    refreshSoon: () => controller.refreshSoon(),
    openRun: (page) => controller.go(page),
    retry: () => controller.refresh(),
    openGitHubPage: (page) => actOpenGitHubPage(data, page),
    openLink: (act, target) => {
      if (act === 'link-view') actOpenWeb(target.url, target.title || 'GitHub');
      else if (act === 'link-browser') void optionalApi()?.openExternal?.(target.url);
      else openCommit(data, target.sha);
    },
  };
  manage = new ManageController(host, isManagePage(data.page.kind) ? data.page.kind : 'caches');
  data.extra.set('manage', manage);
  return manage;
}

function ManagePageView({ controller, data, kind }: Readonly<{ controller: ActionsTabController; data: RepoData; kind: ManagePage }>): ReactElement {
  const manage = manageController(controller, data);
  manage.show(kind);
  return <ManageView controller={manage} />;
}

// --- The run and job pages ---

/** The run asked for from elsewhere was read, or GitHub has it no more. */
function tellWhoAsked(controller: ActionsTabController, data: RepoData): void {
  const { page } = data;
  const entry = page.kind === 'run' ? runEntry(data, page) : undefined;
  if (page.kind === 'run' && entry) wasRunRead(controller.project.id, repoPathOf(controller), { runId: page.runId, code: entry.error ? entry.errorCode : null });
}

function runHost(controller: ActionsTabController, data: RepoData): RunHost {
  return {
    go: (next, opts) => {
      if (next.kind === 'run' && !opts) {
        runTab(controller, data, next.tab);
        return;
      }
      controller.go(next, opts);
    },
    back: () => controller.back(),
    notice: (notice) => controller.setNotice(notice),
    openWeb: (url, title) => actOpenWeb(url, title),
    menu: (items, anchor) => {
      pageDeps.showContextMenu(items, { anchor });
    },
    rate: (rate) => {
      data.rate = rate;
    },
    refreshSoon: () => controller.refreshSoon(),
    rerunDialog: (run, opts) => {
      actRerunDialog(controller, run, opts);
    },
    retry: () => controller.refresh(),
    changed: () => controller.bump(),
    loaded: (what, answer) => {
      tellWhoAsked(controller, data);
      // The run's Workflow file page reads the file at the run's commit.
      const page = data.page;
      if (what === 'run' && answer && 'run' in answer && page.kind === 'run' && page.tab === 'workflow' && !answer.workflow?.dynamic) {
        const { run } = answer;
        ensureFile(controller, data, run.path, run.sha);
      }
      controller.schedule();
    },
    dialog: (open) => {
      controller.state.dialogOpen = open;
    },
  };
}

/** What a run says of its workflow file: its place, whether the repository has none, the file as read, and whether it is to be read. */
function workflowFileOf(data: RepoData, answer: RunAnswer | null | undefined) {
  const run = answer?.run;
  const dynamic = !!answer?.workflow?.dynamic;
  const file = run ? data.files.get(`${run.path}@${run.sha}`) : undefined;
  const reading = !!run && !dynamic && (!file || (!file.data && file.loading));
  return { run, dynamic, file, reading };
}

/** What stands under the head of the Workflow file tab: that the file is being read, why it was not, or the file. */
function workflowFileBody(controller: ActionsTabController, { file, reading, filePath }: Readonly<{ file: Entry<WorkflowFile> | undefined; reading: boolean; filePath: string }>): ReactElement {
  if (reading || !file) return <Loading text="Reading the workflow file…" />;
  if (!file.data) return <ErrorBlock entry={file} what="The workflow file" onRetry={() => controller.refresh()} />;
  return (
    <>
      {file.data.error ? (
        <div className="act-banner act-banner--warn">
          <span>{file.data.error}</span>
        </div>
      ) : null}
      <YamlViewer text={file.data.text || ''} filePath={filePath} />
    </>
  );
}

/** What the legacy page added under a run's head on its Workflow file tab: the file at the run's commit. */
function RunWorkflowFile({ controller, data, page }: Readonly<{ controller: ActionsTabController; data: RepoData; page: Extract<Page, { kind: 'run' }> }>): ReactElement | null {
  const entry = runEntry(data, page);
  const { run, dynamic, file, reading } = workflowFileOf(data, entry?.data);
  React.useEffect(() => {
    if (reading && run) ensureFile(controller, data, run.path, run.sha);
  });
  if (!run) return null;
  if (dynamic) return <div className="act-empty-list">GitHub runs this workflow itself: it has no file in the repository.</div>;
  return (
    <>
      <div className="act-section-head act-file-head">
        <h3>Workflow file</h3>
        <span className="act-mono">{run.path}</span>
        <button type="button" className="act-link act-mono" data-act="open-commit" data-sha={run.sha} onClick={() => openCommit(data, run.sha)}>
          {AM.shortSha(run.sha)}
        </button>
      </div>
      {workflowFileBody(controller, { file, reading, filePath: run.path })}
    </>
  );
}

function RunPageView({ controller, data, page }: Readonly<{ controller: ActionsTabController; data: RepoData; page: RunPageRef }>): ReactElement {
  const hostRef = React.useRef<{ data: RepoData; host: RunHost } | null>(null);
  if (!hostRef.current || hostRef.current.data !== data) hostRef.current = { data, host: runHost(controller, data) };
  const token = kept(data.extra, 'run-token') || 0;
  return (
    <>
      <RunView projectId={controller.project.id} repoPath={repoPathOf(controller)} remote={data.remote} canWrite={!!data.repo?.canWrite} repo={data.repo} page={page} host={hostRef.current.host} refreshToken={token} keep={data.extra} />
      {page.kind === 'run' && page.tab === 'workflow' ? <RunWorkflowFile controller={controller} data={data} page={page} /> : null}
    </>
  );
}

// --- The tab ---

export const ACTIONS_HOOKS: PageHooks = {
  load(controller, page, { quiet }) {
    const data = controller.current()?.data;
    if (!data) return;
    if (page.kind === 'run' || page.kind === 'job') {
      // A new page reads itself when it is drawn; reading the one on screen again goes through the page's token.
      if (!quiet) return;
      data.extra.set('run-token', (kept(data.extra, 'run-token') || 0) + 1);
      controller.bump();
    } else if (isManagePage(page.kind)) {
      const manage = manageController(controller, data);
      manage.show(page.kind);
      manage.load(page.kind, { quiet });
    }
  },
  click(controller, target) {
    const current = controller.current();
    if (!current) return;
    const { data } = current;
    const page = data.page;
    if (page.kind !== 'run' && page.kind !== 'job') return;
    const act = target.dataset.act;
    if (act === 'run-tab') runTab(controller, data, target.dataset.tab || 'summary');
    else if (act === 'open-job') {
      const job = findJob(data, target.dataset.id);
      controller.go({ kind: 'job', runId: page.runId || Number(job?.runId), jobId: Number(target.dataset.id), attempt: page.attempt || null }, { replace: page.kind === 'job' });
    }
  },
};

export function renderActionsPage(controller: ActionsTabController, data: RepoData): React.ReactNode {
  const { page } = data;
  if (page.kind === 'run' || page.kind === 'job') return <RunPageView controller={controller} data={data} page={page} />;
  if (isManagePage(page.kind)) return <ManagePageView controller={controller} data={data} kind={page.kind} />;
  return null;
}

/** actActiveBody: the tab is the one on screen for its project (Git → Actions), in this body. */
export function activeBody(project: Project, body: Element | null): boolean {
  if (body && !body.isConnected) return false;
  if (pageDeps.selectedProject()?.id !== project.id) return false;
  if (pageDeps.projectTab(project) !== 'git') return false;
  return pageDeps.projectGitView(project) === 'actions';
}

/** The whole Actions tab of a project, in `body` (the Git workspace's view). */
export function WiredActionsTab({ project, body = null, ...props }: { project: Project; body?: Element | null } & Omit<ActionsTabProps, 'project'>): ReactElement {
  const isActive = React.useCallback(() => activeBody(project, body), [project, body]);
  return <ActionsTab project={project} hooks={ACTIONS_HOOKS} renderPage={renderActionsPage} isActive={isActive} {...props} />;
}
