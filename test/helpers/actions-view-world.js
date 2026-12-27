// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What actions-view.test.js and actions-view-run-controls.test.js share.

function loadContext() {
  globalThis.window = { api: {}, ActionsModel: require('../../shared/src/actions-model.ts') };
  const React = require('react');
  const { renderToStaticMarkup } = require('react-dom/server');
  const markup = (component, props) => renderToStaticMarkup(React.createElement(component, props));
  const noop = () => {};
  const Tab = require('../../src/renderer/views/actions/tab/ActionsTab.tsx');
  const TabController = require('../../src/renderer/views/actions/tab/controller.ts');
  const Dialogs = require('../../src/renderer/views/actions/tab/dialogs.tsx');
  const DialogMarkup = require('../../testing/actions-dialog-markup.tsx');
  const Run = require('../../src/renderer/views/actions/run/RunPage.tsx');
  const Job = require('../../src/renderer/views/actions/run/JobPage.tsx');
  const Manage = require('../../src/renderer/views/actions/manage/ManageView.tsx');
  const { ManageController } = require('../../src/renderer/views/actions/manage/controller.ts');
  const runKey = (runId, attempt) => `${runId}@${attempt || ''}`;
  // What the legacy repository data held beside the tab's: the run pages' entries (in `extra`, where the
  // sidebar and the polling read them), their logs, and Management's readings.
  const prefixed = (extra, prefix) => ({ set: (key, value) => extra.set(`${prefix}${key}`, value), get: (key) => extra.get(`${prefix}${key}`) });
  const actRepoData = (remote = null) => {
    const data = TabController.actRepoData(remote);
    const entry = () => TabController.actEntry();
    return Object.assign(data, {
      run: prefixed(data.extra, 'run:'),
      job: prefixed(data.extra, 'job:'),
      openSteps: new Map(),
      stepLogs: new Map(),
      foldedGroups: new Map(),
      timestamps: false,
      logSearch: '',
      caches: { opts: { ref: '', key: '', sort: 'last_accessed_at', direction: 'desc', page: 1 }, entry: entry() },
      runners: entry(),
      deployments: { environment: null, entry: entry(), more: [] },
    });
  };
  const manage = (page, component) => (data) => {
    const host = { projectId: 'p1', repoPath: '/repo', remote: () => null, canWrite: () => !!data.repo?.canWrite, setNotice: noop, setRate: noop, loaded: noop, setDialogOpen: noop, refreshSoon: noop, openRun: noop, retry: noop, openGitHubPage: noop, openLink: noop };
    const snap = { page, caches: data.caches, runners: data.runners, deployments: data.deployments };
    return markup(component, { controller: new ManageController(host, page), snap });
  };
  return {
    window: globalThis.window,
    actRepoData,
    actRunKey: runKey,
    actRunRowHtml: (run, { now = new Date() } = {}) => markup(Tab.RunRow, { run, now }),
    actRunMenuItems: Dialogs.actRunMenuItems,
    actCountText: Tab.countText,
    actRunsListHtml: (data, entry) => markup(Tab.RunsList, { data, entry }),
    actSideHtml: (data, { showAll = false } = {}) => {
      data.sideAll = showAll;
      return markup(Tab.Sidebar, { data });
    },
    actWorkflowHeadHtml: (data, workflow, form) => markup(Tab.WorkflowHead, { data, workflow, form: form || undefined }),
    actDispatchFieldHtml: DialogMarkup.actDispatchFieldHtml,
    actDispatchFieldsHtml: DialogMarkup.actDispatchFieldsHtml,
    actPollDelay: TabController.actPollDelay,
    actGraphHtml: (graph, { open = new Set(), zoom = 1, workflow = null } = {}) => markup(Run.GraphBody, { graph, open, zoom, workflow, onAct: noop }),
    actFitZoom: Run.fitZoom,
    actAnnotationsHtml: (byJob, jobs, { sha = '', title = 'Annotations' } = {}) => markup(Run.Annotations, { byJob, jobs, sha, title, onAct: noop }),
    actArtifactsHtml: (artifacts, { canWrite = false, now = new Date() } = {}) => markup(Run.Artifacts, { artifacts, canWrite, now, onAct: noop }),
    actRunWaitsHtml: (answer, { canWrite = false, now = new Date() } = {}) => markup(Run.Waits, { answer, canWrite, now, onAct: noop }),
    actRunHeadHtml: (answer, { canWrite = false } = {}) => markup(Run.RunHead, { answer, canWrite, onAct: noop }),
    actUsageHtml: (answer, now = new Date()) => markup(Run.Usage, { answer, now }),
    actLogHtml: (text, { stepKey = '', open = new Set(), timestamps = false, search = '' } = {}) => markup(Job.Log, { text, stepKey, open, timestamps, search, onAct: noop }),
    actStepsHtml: (job, data, { now = new Date() } = {}) =>
      markup(Job.Steps, {
        job,
        open: data.openSteps.get(String(job.id)) || new Set(),
        logs: data.stepLogs,
        folded: data.foldedGroups,
        timestamps: data.timestamps,
        search: data.logSearch,
        now,
        onAct: noop,
      }),
    actJobHeadHtml: (job, run, { canWrite = false, now = new Date() } = {}) => markup(Job.JobHead, { job, run, canWrite, now, onAct: noop }),
    actCachesHtml: manage('caches', Manage.CachesPage),
    actRunnersHtml: manage('runners', Manage.RunnersPage),
    actDeploymentsHtml: manage('deployments', Manage.DeploymentsPage),
    actDeploymentState: Manage.deploymentState,
  };
}

const ctx = loadContext();
const NOW = new Date('2026-01-10T12:00:00Z');
const SHA = 'abcdef1234567890abcdef1234567890abcdef12';

function run(extra = {}) {
  return {
    id: 900,
    number: 42,
    attempt: 1,
    title: 'Fix the widget',
    workflowId: 11,
    workflow: 'CI',
    path: '.github/workflows/ci.yml',
    event: 'push',
    status: 'completed',
    conclusion: 'success',
    branch: 'main',
    sha: SHA,
    actor: 'dev-one',
    triggeringActor: 'dev-one',
    headRepository: 'acme/widgets',
    fromFork: false,
    pullRequests: [],
    createdAt: '2026-01-10T11:00:00Z',
    startedAt: '2026-01-10T11:00:00Z',
    updatedAt: '2026-01-10T11:03:08Z',
    url: 'https://github.com/acme/widgets/actions/runs/900',
    ...extra,
  };
}

function job(id, name, extra = {}) {
  return { id, name, status: 'completed', conclusion: 'success', startedAt: '2026-01-10T11:00:00Z', completedAt: '2026-01-10T11:01:00Z', url: `https://github.com/acme/widgets/actions/runs/900/job/${id}`, labels: [], steps: [], ...extra };
}

function repoData(extra = {}) {
  const data = ctx.actRepoData(null);
  data.repo = { nameWithOwner: 'acme/widgets', host: 'github.com', owner: 'acme', repo: 'widgets', canWrite: true, isAdmin: false, defaultBranch: 'main' };
  return Object.assign(data, extra);
}

module.exports = { ctx, NOW, SHA, run, job, repoData };
