// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Actions view, in React now (src/renderer/views/actions: the tab, the
// run and job pages, Management): the pure parts. Each legacy builder this
// test checked (actRunRowHtml, actSideHtml, actGraphHtml…) is the component
// that replaced it, drawn as static markup with the same inputs; the state
// helpers are the controllers'. Without a document nothing is painted; the
// HTML each part draws, and what it offers to whom, is checked.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { ctx, run, NOW, repoData, job, SHA } = require('./helpers/actions-view-world');

// --- The runs ---

test("a run's row says its state, its title and what started it, as GitHub's list does", () => {
  const html = ctx.actRunRowHtml(run({ conclusion: 'failure' }), { now: NOW });
  assert.match(html, /act-state--failure/);
  assert.match(html, /aria-label="failed: Fix the widget"/);
  assert.match(html, /CI #42: Commit abcdef1 pushed by dev-one/);
  assert.match(html, /<span class="act-branch" title="main">main<\/span>/);
  assert.match(html, /3m 8s/);
  assert.match(html, /data-act="run-menu" data-id="900"/);
  // A fork's branch carries its owner, and a running run says so instead of a duration.
  const fork = ctx.actRunRowHtml(run({ fromFork: true, headRepository: 'someone/widgets', branch: 'feature', status: 'in_progress', conclusion: null }), { now: NOW });
  assert.match(fork, />someone:feature</);
  assert.match(fork, /act-state--running/);
  assert.match(ctx.actRunRowHtml(run({ status: 'queued', conclusion: null }), { now: NOW }), />Queued</);
  // Titles are text, never markup.
  assert.match(ctx.actRunRowHtml(run({ title: '<img src=x>' }), { now: NOW }), /&lt;img src=x&gt;/);
});

test('a run\'s "…" offers only what the account may do', () => {
  const keys = (r, canWrite) => JSON.parse(JSON.stringify(ctx.actRunMenuItems(r, { canWrite }))).map((i) => i.key || '—');
  assert.deepEqual(keys(run(), false), ['view-file', '—', 'web', 'browser']);
  assert.deepEqual(keys(run(), true), ['view-file', 'rerun', '—', 'web', 'browser', '—', 'delete']);
  assert.deepEqual(keys(run({ conclusion: 'failure' }), true), ['view-file', 'rerun', 'rerun-failed', '—', 'web', 'browser', '—', 'delete']);
  assert.deepEqual(keys(run({ status: 'in_progress', conclusion: null }), true), ['view-file', 'cancel', '—', 'web', 'browser']);
  assert.ok(keys(run({ conclusion: 'action_required' }), true).includes('approve'));
});

test("the count over the list is GitHub's, capped at 2,500+, and says when the free words filter a page", () => {
  const data = repoData();
  assert.equal(ctx.actCountText(data, { data: { total: 31000, runs: [] } }), '2,500+ workflow runs');
  assert.equal(ctx.actCountText(data, { data: { total: 1, runs: [] } }), '1 workflow run');
  data.query = 'is:failure';
  assert.equal(ctx.actCountText(data, { data: { total: 4, runs: [] } }), '4 workflow run results');
  data.query = 'widget';
  assert.equal(ctx.actCountText(data, { data: { total: 40, runs: [run(), run({ id: 901, title: 'Other' })] } }), '1 of this page\'s 2 runs match "widget"');
});

test('the list says when nothing matched, and pages like GitHub', () => {
  const data = repoData({ query: 'is:failure' });
  assert.match(ctx.actRunsListHtml(data, { data: { total: 0, runs: [] } }), /No results matched your search\./);
  assert.match(ctx.actRunsListHtml(data, { data: { total: 0, runs: [] } }), /Clear filter/);
  data.query = '';
  data.pageNo = 2;
  const html = ctx.actRunsListHtml(data, { data: { total: 60, runs: [run()] } }, NOW);
  assert.match(html, /Page 2 of 3/);
  assert.doesNotMatch(html, /data-act="page-prev" disabled/);
  assert.match(ctx.actRunsListHtml(data, { loading: true }), /Reading workflow runs/);
  assert.match(ctx.actRunsListHtml(data, { error: 'Nope', errorCode: 'gh-auth' }), /Sign in to GitHub/);
});

test('the sidebar lists the workflows, the disabled ones marked, and Management', () => {
  const workflows = [
    { id: 1, name: 'CI', path: '.github/workflows/ci.yml', state: 'active', dynamic: false },
    { id: 2, name: 'Nightly', path: '.github/workflows/nightly.yml', state: 'disabled_inactivity', dynamic: false },
  ];
  const data = repoData();
  data.workflows.data = { workflows, lockfile: false };
  data.page = { kind: 'runs', workflowId: 1 };
  const html = ctx.actSideHtml(data);
  assert.match(html, /data-act="nav-workflow" data-id="1"[^>]*>.*CI/);
  assert.match(html, /class="act-nav-item is-on" data-act="nav-workflow" data-id="1"/);
  assert.match(html, /Nightly<\/span><span class="act-nav-tag">Disabled<\/span>/);
  for (const label of ['Caches', 'Deployments', 'Runners', 'Attestations', 'Usage metrics', 'Performance metrics']) assert.ok(html.includes(label), label);
  assert.doesNotMatch(html, /Lockfile/);
  data.workflows.data.lockfile = true;
  assert.match(ctx.actSideHtml(data), /Lockfile/);
  data.workflows.data.workflows = Array.from({ length: 60 }, (_, i) => ({ id: i + 1, name: `W${i}`, path: '', state: 'active' }));
  assert.match(ctx.actSideHtml(data), /Show more workflows/);
  assert.doesNotMatch(ctx.actSideHtml(data, { showAll: true }), /Show more workflows/);
});

test("a workflow's page offers Run workflow and Enable only to those who may, and says why it is off", () => {
  const workflow = { id: 11, name: 'Deploy', file: 'deploy.yml', path: '.github/workflows/deploy.yml', state: 'active', dynamic: false };
  const form = { data: { available: true, schedule: [{ cron: '0 3 * * *', timezone: 'Europe/Rome' }] } };
  const writer = ctx.actWorkflowHeadHtml(repoData(), workflow, form);
  assert.match(writer, /workflow_dispatch<\/code> event trigger/);
  assert.match(writer, /data-act="dispatch"/);
  assert.match(writer, /<code>0 3 \* \* \*<\/code> \(Europe\/Rome\)/);
  const reader = ctx.actWorkflowHeadHtml(repoData({ repo: { canWrite: false } }), workflow, form);
  assert.doesNotMatch(reader, /data-act="dispatch"|workflow_dispatch/);
  const off = ctx.actWorkflowHeadHtml(repoData(), { ...workflow, state: 'disabled_inactivity' }, null);
  assert.match(off, /at least 60 days/);
  assert.match(off, /data-act="enable"/);
  assert.doesNotMatch(ctx.actWorkflowHeadHtml(repoData({ repo: { canWrite: false } }), { ...workflow, state: 'disabled_manually' }, null), /data-act="enable"/);
});

test('each "Run workflow" field is drawn for its type, with its default', () => {
  const field = (extra) => ({ name: 'target', type: 'string', description: '', required: false, default: '', options: [], ...extra });
  assert.match(ctx.actDispatchFieldHtml(field({ type: 'boolean', default: 'true' })), /type="checkbox"[^>]*data-input="target" checked/);
  const choice = ctx.actDispatchFieldHtml(field({ type: 'choice', options: ['staging', 'production'], default: 'production' }));
  assert.match(choice, /<option value="production" selected>/);
  assert.match(ctx.actDispatchFieldHtml(field({ type: 'environment' }), ['staging']), /<select[^>]*><option value=""><\/option><option value="staging">/);
  assert.match(ctx.actDispatchFieldHtml(field({ type: 'number', default: '3' })), /type="number"[^>]*value="3"/);
  assert.match(ctx.actDispatchFieldHtml(field({ required: true, description: 'Where to deploy' })), /Where to deploy <span class="act-required"/);
  assert.match(ctx.actDispatchFieldHtml(field({ default: '"><script>' })), /value="&quot;&gt;&lt;script&gt;"/);
  assert.match(ctx.actDispatchFieldsHtml({ available: false, reason: 'No trigger here.' }), /No trigger here\./);
  assert.match(ctx.actDispatchFieldsHtml({ available: true, fields: [] }), /takes no inputs/);
});

test('the view reads again every 30 s on a list, every 5 s on a running run, never on a finished one or past the budget', () => {
  const data = repoData();
  assert.equal(ctx.actPollDelay(data), 30_000);
  assert.equal(ctx.actPollDelay(data, { focused: false }), 60_000);
  data.page = { kind: 'run', runId: 900, attempt: null };
  data.run.set(ctx.actRunKey(900, null), { data: { run: run({ status: 'in_progress', conclusion: null }) } });
  assert.equal(ctx.actPollDelay(data), 5_000);
  data.run.set(ctx.actRunKey(900, null), { data: { run: run() } });
  assert.equal(ctx.actPollDelay(data), null);
  data.page = { kind: 'runs', workflowId: null };
  data.rate = { remaining: 150, limit: 5000 };
  assert.equal(ctx.actPollDelay(data), null);
});

// --- A run ---

const AM = () => ctx.window.ActionsModel;

test('the graph draws a matrix as a group, its jobs on demand, and jobs not started as waiting', () => {
  const yamlJobs = [
    { key: 'build', needs: [], matrix: true },
    { key: 'deploy', needs: ['build'] },
  ];
  const jobs = [job(1, 'build (linux)'), job(2, 'build (mac)', { status: 'in_progress', conclusion: null, completedAt: null })];
  const graph = AM().graphLayout(yamlJobs, jobs, NOW.getTime());
  const closed = ctx.actGraphHtml(graph, { open: new Set(), zoom: 1 });
  assert.match(closed, /Matrix: build/);
  assert.match(closed, /1 of 2 jobs completed/);
  assert.match(closed, /Show all jobs/);
  assert.match(closed, /act-node act-node--idle" data-node="deploy"/);
  assert.match(closed, /style="zoom:1"/); // React writes the style without the space
  const open = ctx.actGraphHtml(graph, { open: new Set(['build']), zoom: 0.8 });
  assert.match(open, /data-act="open-job" data-id="2"/);
  assert.match(open, /Show less/);
  assert.equal(ctx.actGraphHtml({ columns: [], edges: [], nodes: [] }), '');
});

test("Fit measures the graph's columns, so pressing it again keeps the same zoom", () => {
  // A graph as Chromium lays it out: the columns keep their place at any zoom, the graph itself grows
  // to fill its room (min-width: 100%) as it is zoomed out.
  const scroller = (columnsEnd, zoom) => {
    const graph = {
      style: { zoom },
      get scrollWidth() {
        return Math.max(columnsEnd, Math.round(888 / this.style.zoom));
      },
      // Away from zoom 1 the snapped borders move the last column's end.
      lastElementChild: {
        offsetWidth: 220,
        get offsetLeft() {
          return columnsEnd - 220 - (graph.style.zoom === 1 ? 0 : 8);
        },
      },
    };
    return { clientWidth: 888, querySelector: () => graph };
  };
  for (const [columnsEnd, fit] of [
    [484, 1],
    [1386, 0.61],
    [4000, 0.4],
  ]) {
    for (const zoom of [1.6, 1, 0.7, fit, 0.4]) {
      const room = scroller(columnsEnd, zoom);
      assert.equal(ctx.actFitZoom(room), fit);
      assert.equal(room.querySelector().style.zoom, zoom);
    }
  }
  assert.equal(ctx.actFitZoom(null), 1);
});

test("annotations are counted by level and grouped by job; GitHub's own notices on .github have no file", () => {
  const jobs = [job(1, 'lint'), job(2, 'test')];
  const html = ctx.actAnnotationsHtml(
    {
      1: { items: [{ level: 'failure', title: 'ESLint', message: 'no-unused-vars', path: 'src/a.js', startLine: 4 }], total: 1 },
      2: {
        items: [
          { level: 'notice', message: 'Ubuntu moves', path: '.github', startLine: 1 },
          { level: 'notice', message: 'two', path: '' },
        ],
        total: 5,
      },
    },
    jobs,
    { sha: SHA },
  );
  assert.match(html, /1 error and 2 notices/);
  assert.match(html, /data-act="open-annotation" data-path="src\/a.js" data-line="4"/);
  assert.match(html, /src\/a\.js#L4/);
  assert.doesNotMatch(html, /data-path="\.github"/);
  assert.match(html, /3 more annotations on GitHub/);
  assert.equal(ctx.actAnnotationsHtml({}, jobs), '');
});
