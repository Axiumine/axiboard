// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// @ts-check
'use strict';
// The project page: a tab of the project in a window of its own, the Move button, what main tells the page.
// Part of scenarios.js, which says what these scenarios drive and loads them in order.
const { SCENARIOS, run, bare, beta, many, q } = require('./scenarios-base');
const { withPlan } = require('./scenarios-plan-fake');
const { loadProjectPage } = require('./project-page');
const { must } = require('../../must.ts');

// ---- window: a tab of the project in a window of its own ----

/** The compare and file windows' queries. */
const COMPARE = { repo: '/demo/alpha-app', hashes: ['a1b2c3', 'd4e5f6'], labels: ['main', 'feature'], subjects: ['First', 'Second'] };
const FILE = { repo: '/demo/alpha-app', path: 'src/deep/file.js', kind: 'modified', fromRev: 'a1', toRev: 'b2' };

/**
 * A scenario of a project window.
 * @param {NonNullable<import('./types').ProjectPageOptions['window']>} window
 * @param {(page: import('./types').ProjectPage, add: import('./types').AddStep) => Promise<void>} [after]
 * @param {import('./types').ProjectPageOptions} [more]
 */
const windowScenario =
  (window, after, more = {}) =>
  (/** @type {import('./types').Golden} */ golden) =>
    run(golden, many({ window, ...more }), async (page, add) => {
      add('loaded: the window class on the body, PROJECT_WINDOW from the query', { extra: { bodyClass: page.doc.body.className, projectWindow: page.env.eval('PROJECT_WINDOW') }, selectors: { html: '#main' } });
      await page.env.run((w) => w.showProjectWindow());
      add('showProjectWindow: the project on its tab, the title, no sidebar chrome', { extra: { projectWindow: page.env.eval('PROJECT_WINDOW') } });
      if (after) await after(page, add);
    });

for (const tab of ['overview', 'plan', 'todos', 'files', 'git', 'knowledge', 'env', 'settings']) {
  SCENARIOS[`window-tab-${tab}`] = windowScenario({ projectId: 'p1', tab });
}
SCENARIOS['window-no-tab'] = windowScenario({ projectId: 'p1' });
SCENARIOS['window-unknown-tab'] = windowScenario({ projectId: 'p1', tab: 'nonsense' });
SCENARIOS['window-note'] = windowScenario({ projectId: 'p1', tab: 'note' });
SCENARIOS['window-compare'] = windowScenario({ projectId: 'p1', tab: 'git', compare: COMPARE });
SCENARIOS['window-file'] = windowScenario({ projectId: 'p1', tab: 'git', file: FILE });
SCENARIOS['window-compare-wins-over-file'] = windowScenario({ projectId: 'p1', tab: 'git', compare: COMPARE, file: FILE });
SCENARIOS['window-compare-on-another-tab'] = windowScenario({ projectId: 'p1', tab: 'plan', compare: COMPARE });
SCENARIOS['window-invalid-query'] = (/** @type {import('./types').Golden} */ golden) =>
  run(golden, many(), async (page, add) => {
    /** @type {object[]} */ const reads = [];
    for (const [label, window] of /** @type {Array<[string, NonNullable<import('./types').ProjectPageOptions['window']>]>} */ ([
      ['compare is not JSON', { projectId: 'p1', tab: 'git', compare: 'not json', file: 'also not' }],
      ['compare lacks hashes', { projectId: 'p1', tab: 'git', compare: { repo: '/demo/x' } }],
      ['compare has a repo that is not text', { projectId: 'p1', tab: 'git', compare: { repo: 5, hashes: [] } }],
      ['file has an empty path', { projectId: 'p1', tab: 'git', file: { repo: '/demo/x', path: '' } }],
      ['file lacks the repo', { projectId: 'p1', tab: 'git', file: { path: 'a.js' } }],
      ['compare is JSON null', { projectId: 'p1', compare: 'null' }],
      ['no project id', { projectId: '' }],
    ])) {
      const other = await loadProjectPage(golden, many({ window }));
      reads.push({ label, projectWindow: other.env.eval('PROJECT_WINDOW'), bodyClass: other.doc.body.className });
      other.env.close();
    }
    add('what PROJECT_WINDOW makes of a query that is not what main sends', { extra: { reads } });
  });
SCENARIOS['window-missing-project'] = windowScenario({ projectId: 'gone', tab: 'plan' }, async (page, add) => {
  add('the placeholder says so and the title too', { extra: { text: q(page, '#placeholder p').textContent } });
});

SCENARIOS['window-switch-tab'] = windowScenario({ projectId: 'p1', tab: 'overview' }, async (page, add) => {
  const state = () => ({ tab: page.env.eval('PROJECT_WINDOW.tab'), href: page.w.location.href });
  page.log.splice(0);
  await page.env.click('.ws-window-tab-btn[data-window-tab="plan"]');
  add('a tab of the strip: main moves the window, the query keeps the tab, the page shows it', { extra: state() });
  await page.env.click('.ws-window-tab-btn[data-window-tab="plan"]');
  add('the tab it is on asks nothing', { extra: state() });
  page.env.fake.setResult('switchProjectWindowTab', () => Promise.resolve({ switched: false }));
  await page.env.click('.ws-window-tab-btn[data-window-tab="git"]');
  add('main brought another window forward: this one stays', { extra: state() });
  page.env.fake.setResult('switchProjectWindowTab', () => Promise.reject(new Error('no window')));
  await page.env.click('.ws-window-tab-btn[data-window-tab="env"]');
  add('a failing call changes nothing', { extra: state() });
  page.env.fake.setResult('switchProjectWindowTab', () => Promise.resolve({ switched: true }));
  await page.env.run((w) => w.switchProjectWindowTab(page.project('p1'), 'nonsense'));
  add('a tab that has no label asks nothing', { extra: state() });
  await page.env.run((w) => w.switchProjectWindowTab(page.project('p1'), 'settings'));
  add('Settings', { extra: state() });
});

SCENARIOS['window-switch-tab-in-main'] = (golden) =>
  run(golden, many(), async (page, add) => {
    await page.open('p1');
    await page.env.run((w) => w.switchProjectWindowTab(page.project('p1'), 'plan'));
    add('in the main window switchProjectWindowTab does nothing', {});
  });

SCENARIOS['window-open-tab-window'] = (golden) =>
  run(golden, many(), async (page, add) => {
    const result = await page.env.run((w) => w.openProjectTabWindow(page.project('p1'), 'plan'));
    add("openProjectTabWindow opens the project's tab in a window: the main process' answer is returned", { extra: { returned: result === undefined ? null : result } });
    await page.env.run((w) => w.openProjectTabWindow(page.project('p1'), 'files'));
    add('the Files tab leaves the Files view for the window first');
  });

SCENARIOS['window-header-html'] = windowScenario({ projectId: 'p1', tab: 'plan' }, async (page, add) => {
  const project = page.project('p1');
  /** @type {Record<string, unknown>} */
  const out = {};
  for (const tab of ['overview', 'plan', 'todos', 'files', 'git', 'knowledge', 'env', 'settings', 'unknown', 'session']) {
    out[`${tab}Html`] = await page.env.run((w) => w.projectWindowHeaderHtml(project, tab));
  }
  out.tabsHtml = await page.env.run((w) => ['overview', 'files', 'settings'].map((tab) => w.tabWithWindow(tab, `<button>${tab}</button>`)));
  add("the header of a window for each tab, and the strip's tab with its window button", { extra: { ...out, title: page.doc.title } });
});

SCENARIOS['window-header-titles'] = (/** @type {import('./types').Golden} */ golden) =>
  run(golden, many(), async (page, add) => {
    /** @type {object[]} */ const titles = [];
    for (const window of /** @type {Array<NonNullable<import('./types').ProjectPageOptions['window']>>} */ ([
      { projectId: 'p1', tab: 'git', compare: COMPARE },
      { projectId: 'p1', tab: 'git', file: FILE },
      { projectId: 'p1', tab: 'note' },
      { projectId: 'p1', tab: 'git', file: { repo: '/demo/x', path: '/' } },
      { projectId: 'p1', tab: 'files' },
    ])) {
      const other = await loadProjectPage(golden, many({ window }));
      await other.env.run((w) => w.showProjectWindow());
      titles.push({ tab: window.tab, title: other.doc.title, header: other.nodeHtml(must(other.doc.querySelector('.ws-header'))) });
      other.env.close();
    }
    add('the title and header of a comparison, a file, the note, a file named by a slash and a plain tab', { extra: { titles } });
  });

SCENARIOS['window-run-in-main'] = windowScenario({ projectId: 'p1', tab: 'overview' }, async (page, add) => {
  page.log.splice(0);
  const session = page.project('p1').sessions[0];
  await page.env.run((w) => {
    w.openSession(session);
    w.selectSession(session);
    w.showSession('s1');
    w.launchNewSession({ projectPath: '/demo/alpha', projectId: 'p1' }, { runtime: 'claude' });
    w.openRawTerminalSession({ projectPath: '/demo/alpha' });
  });
  add('every function that needs the terminals is replaced by a call to the main window', { extra: { runNames: page.env.eval('PROJECT_WINDOW_RUN') } });
});

SCENARIOS['window-main-keeps-functions'] = (golden) =>
  run(golden, many(), async (page, add) => {
    const session = page.project('p1').sessions[0];
    await page.env.run((w) => {
      w.openSession(session);
      w.showSession('s1');
      w.launchNewSession({ projectPath: '/demo/alpha' }, {});
    });
    add("in the main window the functions are the page's own", { extra: { bodyClass: page.doc.body.className, projectWindow: page.env.eval('PROJECT_WINDOW') } });
  });

SCENARIOS['window-header-actions'] = windowScenario({ projectId: 'p1', tab: 'git' }, async (page, add) => {
  add('the pin is set up; the window has no New session, Note or Tasks buttons', { extra: { pin: page.doc.querySelectorAll('#tool-window-pin').length, ids: ['ws-new', 'ws-note', 'ws-tasks', 'ws-more'].map((id) => page.doc.getElementById(id) !== null) } });
});

SCENARIOS['window-refresh'] = windowScenario({ projectId: 'p1', tab: 'plan' }, async (page, add) => {
  await page.env.run((w) => w.refreshProjectViews());
  add("a refresh draws the window's page again");
  await page.env.run((w) => w.refreshProjectViews({ reason: 'sessions' }));
  add('a sessions refresh patches the status');
});

// ---- move: the Sessions tab's Move button ----

SCENARIOS['move-popover'] = (golden) =>
  run(golden, many(), async (page, add) => {
    const anchor = page.doc.createElement('button');
    anchor.id = 'move-anchor';
    page.doc.body.appendChild(anchor);
    const session = page.project('p1').sessions[0];
    await page.env.run((w) => w.showMovePopover(session, anchor));
    add("Move shows the session's move items as a menu on the button");
    await page.menuClick('Move s1 to Beta');
    add('choosing a target runs its item');
    page.w.__moveTargets = [];
    await page.env.run((w) => w.showMovePopover(session, anchor));
    add('with no target: a disabled line says there are no projects');
  });

SCENARIOS['move-close-and-dismiss'] = (golden) =>
  run(golden, many(), async (page, add) => {
    const doc = page.doc;
    const make = () => {
      const element = doc.createElement('div');
      element.id = 'popover';
      element.innerHTML = '<span id="inside">in</span>';
      const anchor = doc.createElement('button');
      anchor.id = 'anchor';
      anchor.innerHTML = '<i id="anchor-icon"></i>';
      doc.body.append(element, anchor);
      page.w.openProjectPopover = { element, anchor };
      doc.addEventListener('pointerdown', page.w.dismissProjectPopover);
    };
    const state = () => ({ open: page.w.openProjectPopover !== null, popover: doc.getElementById('popover') !== null });
    const down = (/** @type {string} */ id) => page.env.dispatch(`#${id}`, 'pointerdown', {}, 'MouseEvent');
    await page.env.run((w) => w.closeProjectPopover());
    add('closing with no popover open does nothing', { extra: state() });
    make();
    await down('inside');
    add('a press inside the popover keeps it', { extra: state() });
    await down('anchor-icon');
    add('a press on the anchor keeps it', { extra: state() });
    await down('elsewhere');
    add('a press elsewhere closes it and stops listening', { extra: state() });
    await down('elsewhere');
    add('a second press does nothing', { extra: state() });
    make();
    await page.env.run((w) => w.closeProjectPopover());
    await down('elsewhere');
    add('closing by hand removes the element and the listener', { extra: state() });
    await page.env.run((w) => w.dismissProjectPopover({ target: doc.body }));
    add('dismissing with no popover open does nothing', { extra: state() });
  });

// ---- events: what main tells the page ----

SCENARIOS['events-plan-changed'] = (golden) => {
  const { store, opts } = withPlan();
  return run(golden, opts, async (page, add) => {
    await page.env.emit('onProjectPlanChanged', 'unknown');
    add('a project the page does not know: nothing');
    await page.env.emit('onProjectPlanChanged', 'p2');
    add('another project than the selected one: its files are read again and the list counts refresh');
    page.w.projectsUi.selectedProjectId = 'p1';
    page.w.activeTab = 'stats';
    await page.env.emit('onProjectPlanChanged', 'p1');
    add('on another tab of the app only the counts refresh');
    page.w.activeTab = 'projects';
    await page.env.emit('onProjectPlanChanged', 'p1');
    add('the project selected but its viewer hidden: the counts only');
    await page.open('p1', 'overview');
    store.text['todos.md'] += '- [ ] Added by a session\n';
    await page.env.emit('onProjectPlanChanged', 'p1');
    add('the Overview shown: the page is drawn again and the new todo is counted', { selectors: { html: '#ws-tab-todos-meta' } });
    await page.env.click('.ws-tab[data-tab="todos"]');
    store.text['todos.md'] += '- [ ] Another one\n';
    await page.env.emit('onProjectPlanChanged', 'p1');
    add('a Plan or Todos tab refetches and draws what moved', { selectors: { html: '#ws-body' } });
    await page.env.click('#plan-todo-add');
    store.text['todos.md'] += '- [ ] While typing\n';
    await page.env.emit('onProjectPlanChanged', 'p1');
    add('with a todo field open nothing is drawn', { selectors: { html: '#ws-body' } });
    await page.env.keydown('.ws-todo-input', 'Escape');
    await page.env.run((w) => w.enterWorking(page.project('p1'), page.project('p1').sessions[0]));
    store.text['todos.md'] += '- [ ] While working\n';
    await page.env.emit('onProjectPlanChanged', 'p1');
    add('in the working layout only the Plan and Todos counts move', { selectors: { html: '.ws-tabs' } });
  });
};

SCENARIOS['events-note-changed'] = (golden) =>
  run(golden, { projects: [bare(), beta()], separateTrees: true }, async (page, add) => {
    await page.open('p1');
    add('the note button without a dot', { selectors: { html: '#ws-note' } });
    await page.env.emit('onProjectNoteChanged', 'p1', true);
    add('a note was written: the dot shows', { selectors: { html: '#ws-note' }, extra: { has: page.project('p1').hasNote, copy: page.env.eval('cachedProjectTreeAll.projects[0].hasNote') } });
    await page.env.emit('onProjectNoteChanged', 'p2', true);
    add("another project's note moves only its own flag", { selectors: { html: '#ws-note' }, extra: { p2: page.project('p2').hasNote } });
    await page.env.emit('onProjectNoteChanged', 'p1', false);
    add('the note emptied: the dot hides', { selectors: { html: '#ws-note' } });
    await page.env.emit('onProjectNoteChanged', 'nope', true);
    add('an unknown project changes nothing', { selectors: { html: '#ws-note' } });
    page.w.projectsUi.selectedProjectId = null;
    await page.env.emit('onProjectNoteChanged', 'p1', true);
    add('nothing selected: no dot to move', { selectors: { html: '#ws-note' } });
  });
