// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
const srcPaths = require('../testing/paths');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

// The project page has a Plan tab (the phases of plan-tracker.md) and a Todos
// tab (todos.md), drawn from the same get-project-plan data.

// The project page is TypeScript now (R20b, src/renderer/views/project-page): the tab bar is
// ProjectHeader.tsx, the window tabs are project-window.ts, and their modules run here as the
// classic script that stands for the deleted ones (testing/renderer-classic.js).
const { rendererScript } = require('../testing/renderer-classic');
const PAGE = 'src/renderer/views/project-page';
const header = fs.readFileSync(srcPaths.file(`${PAGE}/ProjectHeader.tsx`), 'utf8');
const between = (text, from, to) => {
  const start = text.indexOf(from);
  const end = text.indexOf(to, start);
  assert.ok(start >= 0 && end > start, `markers ${from} … ${to}`);
  return text.slice(start, end);
};

function load(code) {
  const context = vm.createContext({});
  vm.runInContext(code, context);
  return context;
}

test('Plan and Todos are two tabs of the project page, Todos right after Plan', () => {
  // The tab tables, now views/projects/ui-state.ts.
  const { PROJECT_WORKSPACE_TABS, PLAN_TABS } = require(srcPaths.file('src/renderer/views/projects/ui-state.ts'));
  const nav = { tabs: PROJECT_WORKSPACE_TABS, planTabs: PLAN_TABS };
  assert.deepEqual([...nav.tabs], ['overview', 'session', 'sessions', 'plan', 'todos', 'files', 'git', 'hg', 'queue', 'factory', 'activity', 'knowledge', 'env', 'settings']);
  assert.deepEqual([...nav.planTabs], ['plan', 'todos']);

  // The tab strip is the ScrollingTabs of ProjectHeader.tsx: Plan and Todos, then the tabs of TailTabs.
  // A call too long for its line has its first argument on the next one.
  const strip = between(header, '<ScrollingTabs className="ws-tabs"', '</ScrollingTabs>').replace(/tab\(\s+/g, 'tab(');
  assert.ok(strip.indexOf("tab('plan'") < strip.indexOf("tab('todos'"), 'the tab strip has Plan, then Todos');
  assert.ok(strip.indexOf("tab('todos'") < strip.indexOf('<TailTabs'), 'and the tail after them');
  const tail = between(header, 'function TailTabs', 'export function ProjectHeader');
  assert.ok(tail.indexOf("tab('files'") < tail.indexOf('<VcsTabs'), 'Files, then Git and Mercurial');
  assert.ok(!tail.includes("tab('gitlab'"), 'GitLab is in the Git tab');
  assert.ok(tail.indexOf('<VcsTabs') < tail.indexOf("tab('queue'"), 'the queue comes after Git');
  assert.ok(tail.indexOf("tab('queue'") < tail.indexOf("tab('factory'"), 'and right before Factory');
  assert.ok(tail.indexOf("tab('factory'") < tail.indexOf('<ActivityTabEntry'), 'Activity comes after Factory');
  assert.ok(tail.indexOf('<ActivityTabEntry') < tail.indexOf("tab('knowledge'"), 'and right before Node Knowledge');
  assert.ok(tail.indexOf("tab('knowledge'") < tail.indexOf("tab('env'"), 'Env comes after Node Knowledge');
  assert.ok(tail.indexOf("tab('env'") < tail.indexOf("tab('settings'"), 'and right before Settings');
});

test('each tab opens in a window of its own, Todos as well', () => {
  const loaded = load(rendererScript({ modules: [`views/project-page/project-window`], names: ['PROJECT_WINDOW_TAB_LABELS', 'PROJECT_WINDOW_TAB_ORDER'] }));
  const windows = { labels: loaded.PROJECT_WINDOW_TAB_LABELS, order: loaded.PROJECT_WINDOW_TAB_ORDER };
  assert.deepEqual([...windows.order], ['overview', 'sessions', 'plan', 'todos', 'files', 'git', 'hg', 'queue', 'factory', 'activity', 'knowledge', 'env', 'settings']);
  assert.equal(windows.labels.queue, 'Queue');
  assert.equal(windows.labels.factory, 'Factory');
  assert.equal(windows.labels.activity, 'Activity');
  assert.equal(windows.labels.env, 'Preload');
  assert.equal(windows.labels.plan, 'Plan');
  assert.equal(windows.labels.todos, 'Todos');

  // main.js's PROJECT_WINDOW_TABS, moved to app/project-windows.ts.
  const main = { tabs: require(srcPaths.file('src/main/app/project-windows.ts')).PROJECT_WINDOW_TABS };
  for (const tab of windows.order) assert.ok(main.tabs.has(tab), `main.js opens a window for ${tab}`);
});

/**
 * The classic script that defines planSignature: the TypeScript module of the project page that exports it
 * (the Plan and Todos tabs), or, while legacy projects-view.js still has it, that file's function.
 */
function planSignatureScript() {
  const dir = path.dirname(srcPaths.file(`${PAGE}/routing.ts`));
  for (const name of fs.readdirSync(dir)) {
    if (!/\.tsx?$/.test(name) || !/export function planSignature\b/.test(fs.readFileSync(path.join(dir, name), 'utf8'))) continue;
    return rendererScript({ modules: [`views/project-page/${name.replace(/\.tsx?$/, '')}`], names: ['planSignature'] });
  }
  const legacy = fs.readFileSync(srcPaths.file('public/projects-view.js'), 'utf8');
  return between(legacy, '/**\n * What the Plan tab', '/** The Plan tab');
}

test('a tab redraws only when what it shows moved', () => {
  const { planSignature } = load(planSignatureScript());
  const data = {
    plan: { phases: [{ line: 0, title: 'Phase 1: Start', done: false, items: [{ line: 1, text: 'a', done: false }] }] },
    todos: [{ line: 0, text: 'buy milk', done: false }],
    links: [],
  };
  const state = { data, error: null };
  const plan = planSignature(state, 'plan');
  const todos = planSignature(state, 'todos');

  data.todos = [{ line: 0, text: 'buy milk', done: true }];
  data.links = [{ file: 'todos', itemText: 'buy milk', sessionId: 's1', kind: 'ticked' }];
  assert.equal(planSignature(state, 'plan'), plan, 'a ticked todo leaves the Plan tab alone');
  assert.notEqual(planSignature(state, 'todos'), todos);

  const todosNow = planSignature(state, 'todos');
  data.plan.phases[0].items[0].done = true;
  data.links = [...data.links, { file: 'plan', itemText: 'a', sessionId: 's2', kind: 'ticked' }];
  assert.equal(planSignature(state, 'todos'), todosNow, 'a ticked phase item leaves the Todos tab alone');
  assert.notEqual(planSignature(state, 'plan'), plan);

  assert.equal(planSignature({ data: null, error: 'gone' }, 'todos'), 'error:gone');
});
