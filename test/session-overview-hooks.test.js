// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
const srcPaths = require('../testing/paths');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');

// The Session Overview (session-overview.js) reaches the files shared with
// upstream only through one-line hooks guarded with typeof. This checks that
// each one is where the page needs it.

const read = (name) => fs.readFileSync(srcPaths.file(`public/${name}`), 'utf8');
// R22a: app.js is the TypeScript app shell now (src/renderer/app/shell/*.ts): one module's source, or all of them.
const SHELL = ['core', 'activity', 'ipc', 'sidebar-controls', 'running', 'projects', 'open-session', 'tabs', 'init', 'status-bar', 'state'];
const shell = (name) => fs.readFileSync(srcPaths.file(`src/renderer/app/shell/${name}.ts`), 'utf8');
const shellAll = () => SHELL.map(shell).join('\n');

/** The source of a top-level function: from its header to its closing brace. */
function body(source, header) {
  const start = source.indexOf(header);
  assert.ok(start !== -1, `${header} not found`);
  return source.slice(start, source.indexOf('\n}\n', start) + 2);
}

test('the overview hooks are in place', () => {
  // R23a took the helper scripts' tags off the page (its islands bundle publishes their globals, in their tags' order):
  // the page's scripts as the test harnesses still run them (testing/classic/pages.js).
  const html = require('../testing/classic/pages').withRemovedTags(read('index.html'), 'index');
  const scripts = [...html.matchAll(/<script src="([^"]+)"(?: data-r23a)?><\/script>/g)].map((match) => match[1]);
  // The grid (grid-view.js) and the overview page itself (session-overview.js, R18a) are TypeScript now, installed by the
  // islands bundle (src/renderer/views/grid/grid-view.ts, views/overview/overview.ts), which the page loads before every
  // classic script; the overview imports the grid (R23g: no module publishes page globals).
  assert.ok(scripts.indexOf('islands-index.js') !== -1);
  assert.ok(!scripts.includes('grid-view.js'));
  assert.ok(!scripts.includes('session-overview.js'));
  const islands = fs.readFileSync(srcPaths.file('src/renderer/islands/index.tsx'), 'utf8');
  assert.ok(islands.includes('installSessionOverview();'));
  assert.match(fs.readFileSync(srcPaths.file('src/renderer/views/overview/overview-outer.ts'), 'utf8'), /from '\.\.\/grid\/grid-view';/);
  assert.ok(scripts.indexOf('session-view-model.js') !== -1);
  // session-list.js is TypeScript now (R21, views/sidebar/session-list.ts), installed by the islands bundle: no tag.
  assert.ok(!scripts.includes('session-list.js'));
  assert.ok(islands.includes('installSidebarSessions();'));
  // The overview model is TypeScript now (R18a, views/overview/session-overview-model.ts), installed by the islands bundle.
  assert.ok(!scripts.includes('session-overview-model.js'));
  assert.match(fs.readFileSync(srcPaths.file('src/renderer/views/overview/overview-outer.ts'), 'utf8'), /from '\.\/session-overview-model';/);
  const head = html.slice(0, html.indexOf('</head>'));
  assert.ok(head.includes('<link rel="stylesheet" href="session-overview.css">'));

  // (R23c: the shell imports closeSessionOverview; showStatsPageNow is showStatsPage without the sidebar's reveal.)
  const close = "  closeSessionOverview('page');";
  // The Plans tab is TypeScript now (views/plans/controller.tsx, R15): the same hook, imported (R23).
  const planHook = "closeSessionOverview('page');";
  assert.ok(body(fs.readFileSync(srcPaths.file('src/renderer/views/plans/controller.tsx'), 'utf8'), 'export function hideViewerPanels(): void {').includes(planHook));
  // The project page is TypeScript now (R20b, views/project-page/routing.ts): the same hook, looked up on window when called.
  const projectHook = "maybe.closeSessionOverview?.('page');";
  assert.ok(body(fs.readFileSync(srcPaths.file('src/renderer/views/project-page/routing.ts'), 'utf8'), 'export function hideProjectChrome(): void {').includes(projectHook));
  const app = shellAll();
  assert.ok(body(shell('tabs'), 'function showStatsPageNow(): void {').includes(close));

  // The grid is TypeScript now (src/renderer/views/grid/grid-view.ts).
  const toggle = body(fs.readFileSync(srcPaths.file('src/renderer/views/grid/grid-view.ts'), 'utf8'), 'export function toggleGridView(): unknown');
  assert.ok(
    toggle.startsWith(
      // R23g: grid-view imports what it used by name; the overview's toggle is asked of overview.ts when called.
      "export function toggleGridView(): unknown {\n  // The Session Overview takes the toggle wherever the page has it (index.html's islands install it in every window);\n  // the grid's own toggle below is for a page without it (the grid's goldens). Asked when called, as the script did.\n  const overview = overviewToggle().toggleSessionOverview;\n  if (typeof overview === 'function') return overview();\n",
    ),
    toggle,
  );

  // The old grid no longer comes back on its own after a restart.
  assert.ok(!app.includes("localStorage.getItem('gridViewActive')"));
  // (the `let` is an entry of INITIAL in state.ts now)
  assert.match(app, /^ {2}gridViewActive: \(\) => false,$/m);
  assert.ok(app.includes("localStorage.removeItem('gridViewActive');"));
});

test('Settings and the Task Manager close back onto the overview they covered', () => {
  const hook = "if (typeof reopenCoveredOverview === 'function' && reopenCoveredOverview()) return;";
  // The Settings page is React now (src/renderer/views/settings/SettingsPanel.tsx, closeSettingsViewer).
  const settings = require('node:fs').readFileSync(require('node:path').join(__dirname, '../src/renderer/views/settings/SettingsPanel.tsx'), 'utf8');
  const closeSettings = settings.slice(settings.indexOf('closeSettingsViewer = (): void => {'));
  const settingsHook = 'if (reopenCoveredOverview()) return;';
  // The Task Manager is React now (src/renderer/views/task-manager/controller.ts, closeViewer).
  const tasks = require('node:fs').readFileSync(require('node:path').join(__dirname, '../src/renderer/views/task-manager/controller.ts'), 'utf8');
  const closeTasks = tasks.slice(tasks.indexOf('closeViewer(): void {'));
  const tasksHook = 'if (g.reopenCoveredOverview()) return;';
  void hook;
  for (const [name, close, viewer] of [
    ['settings', closeSettings, 'viewer'],
    ['tasks', closeTasks, 'this.viewer'],
  ]) {
    const at = close.indexOf(name === 'tasks' ? tasksHook : settingsHook);
    assert.ok(at !== -1, name);
    // After the viewer is hidden, before it restores the terminal area.
    assert.ok(close.indexOf(`${viewer}.style.display = 'none';`) < at, name);
    assert.ok(at < close.indexOf(name === 'tasks' ? "if (terminalArea) terminalArea.style.display = '';" : "terminalArea.style.display = '';"), name);
  }
});

test('the overview opens once the active session is restored', () => {
  const app = shell('init');
  // The restore is restoreWorkspace (init.ts): its steps in order, each on its own, the active session before the Overview's hook.
  const start = app.indexOf('async function restoreWorkspace(): Promise<void> {');
  const boot = app.slice(start, app.indexOf('\n}\n', start));
  const restored = boot.indexOf("step('active session', restoreActiveSession);");
  // (R23c: onAppRestored is imported from views/overview/overview.ts.)
  const hook = boot.indexOf("step('overview', onAppRestored);");
  assert.ok(start !== -1 && restored !== -1 && hook > restored, boot);
  assert.ok(app.indexOf('revealActiveSessionInSidebar();', app.indexOf('function restoreActiveSession')) !== -1);
});
