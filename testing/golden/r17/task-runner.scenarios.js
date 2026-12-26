// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
'use strict';
// The scenarios the task runner is held to (R17): a page (task-runner.page.js),
// canned window.api answers, and a list of steps; after each step the driver
// takes a snapshot of the popover, the task buttons, the log view's header and
// terminals, the window.api calls, what the page's other scripts and the fake
// xterm were asked, and the runner's state.
const golden = require('../index.js');
const { withView } = require('../env');
const { loadTaskRunnerPage } = require('./task-runner.page');
const { caller, invoke, must } = require('./call.ts');

const SHOP = '/home/demo/shop';
const LIBS = '/home/demo/libs';
const API = '/home/demo/api';

const task = (/** @type {string} */ label, /** @type {Partial<import('./types').Task>} */ extra = {}) => ({ label, type: 'shell', detail: `npm run ${label}`, supported: true, ...extra });
const run = (/** @type {string} */ projectPath, /** @type {string} */ label, /** @type {string} */ state, /** @type {object} */ extra = {}) => ({ projectPath, label, state, running: state === 'running', ...extra });
const project = (/** @type {string} */ projectPath, /** @type {import('./types').Task[]} */ tasks, /** @type {Partial<import('./types').TaskProject>} */ extra = {}) => ({ projectPath, tasks, hasTaskFile: true, taskError: null, ...extra });

/** A project whose tasks are in every state the popover draws. */
function allStates() {
  return project(SHOP, [
    task('build'),
    task('dev', { run: run(SHOP, 'dev', 'running') }),
    task('lint', { run: run(SHOP, 'lint', 'exited', { exitCode: 0 }) }),
    task('test', { run: run(SHOP, 'test', 'exited', { exitCode: 2 }) }),
    task('compile', { run: run(SHOP, 'compile', 'exited') }),
    task('deploy', { run: run(SHOP, 'deploy', 'failed', { exitCode: 1 }) }),
    task('migrate', { run: run(SHOP, 'migrate', 'failed', { error: 'spawn <ENOENT>' }) }),
    task('crash', { run: run(SHOP, 'crash', 'failed') }),
    task('cleanup', { run: run(SHOP, 'cleanup', 'stopped') }),
    task('all', { type: 'compound', detail: '' }),
    task('odd', { supported: false, detail: '', error: 'Unsupported task type' }),
  ]);
}

/** A project's menu over two folders, as taskPseudoProject builds it. */
function multiFolder() {
  const parent = { inherited: true, parentPath: '/home/demo', filePath: '/home/demo/.vscode/tasks.json' };
  return {
    id: 'proj1', projectPath: SHOP, projectPaths: [SHOP, LIBS, API], hasTaskFile: true, taskError: null,
    tasks: [
      task('build', { projectPath: SHOP, groupLabel: 'shop' }),
      task('dev', { projectPath: SHOP, groupLabel: 'shop', run: run(SHOP, 'dev', 'running') }),
      task('watch', { projectPath: LIBS, groupLabel: 'libs', taskSource: parent, run: run(LIBS, 'watch', 'running') }),
      task('pack', { projectPath: LIBS, groupLabel: 'libs', taskSource: parent }),
      task('serve', { projectPath: API, taskSource: parent }),
    ],
  };
}

/** Canned answers of the task api, set per scenario. */
function createAnswers() {
  /** @type {import('./types').Answers} */ const answers = {
    tasksFor: {}, runs: {}, started: {}, restarted: {}, stopped: {}, failGetRun: false, failList: false,
    projectTasks: {}, results: {},
  };
  answers.results = {
    listTasksForProjects: paths => (answers.failList ? Promise.reject(new Error('offline')) : Promise.resolve(Object.fromEntries(paths.filter(p => p in answers.tasksFor).map(p => [p, answers.tasksFor[p]])))),
    listProjectTasks: p => (answers.failList ? Promise.reject(new Error('offline')) : Promise.resolve(answers.projectTasks[p])),
    getTaskRun: (p, l) => (answers.failGetRun ? Promise.reject(new Error('gone')) : Promise.resolve(answers.runs[`${p}|${l}`] ?? null)),
    startTask: (p, l) => Promise.resolve(Object.hasOwn(answers.started, `${p}|${l}`) ? answers.started[`${p}|${l}`] : run(p, l, 'running')),
    restartTask: (p, l) => Promise.resolve(Object.hasOwn(answers.restarted, `${p}|${l}`) ? answers.restarted[`${p}|${l}`] : run(p, l, 'running')),
    stopTask: (p, l) => Promise.resolve(answers.stopped[`${p}|${l}`] ?? { ok: true }),
    stopAllTasks: () => Promise.resolve({ ok: true }),
  };
  return answers;
}

const ROW = (/** @type {string} */ label) => `.task-popover-row[data-task-label="${label}"]`;
const ACTION = (/** @type {string} */ label) => `${ROW(label)} .task-row-action:not(.restart)`;
const RESTART = (/** @type {string} */ label) => `${ROW(label)} .task-row-action.restart`;
const HEADER_IDS = [
  'terminal-header', 'terminal-header-name', 'terminal-header-id', 'terminal-header-status', 'terminal-header-shell',
  'terminal-header-pty-title', 'terminal-stop-btn', 'terminal-restart-task-btn', 'placeholder', 'grid-viewer',
];

/** The driver of one scenario on a loaded page; its steps are in `steps`. @param {import('./types').TaskRunnerPage<import('../types').Env>} page @param {import('./types').Answers} answers */
function createDriver(page, answers) {
  const { env, effects, terminals, state } = page;
  /** @type {import('./types').TaskWindow} */ const win = env.window;
  const document = env.document;
  /** @type {object[]} */ const steps = [];
  const call = caller(env);
  /** @type {import('./types').Driver['setLexical']} */ const setLexical = (name, value) => { win.eval(`(v) => { ${name} = v; }`)(value); };
  /** @type {() => unknown} */ const stateJson = () => JSON.parse(win.eval(`JSON.stringify({
    activeTaskView,
    stored: sessionStorage.getItem('activeTaskView'),
    views: [...taskLogViews.values()].map(e => ({
      key: e.key, projectPath: e.projectPath, label: e.label, loading: e.loading, outputMirror: e.outputMirror,
      queued: e.queued, visible: e.element.classList.contains('visible'), terminal: e.terminal.id,
      class: e.element.className, style: e.element.getAttribute('style'), container: e.element.parentNode === document.getElementById('terminals'),
    })),
    tasksByPath: [...tasksByPath].map(([k, v]) => [k, v.error, v.hasTaskFile, v.tasks.map(t => t.label + ':' + (t.run ? t.run.state : ''))]),
    popover: openTaskPopover ? {
      projectPath: openTaskPopover.projectPath, projectPaths: openTaskPopover.projectPaths, projectId: openTaskPopover.projectId,
      element: openTaskPopover.element.className, attached: document.body.contains(openTaskPopover.element),
    } : null,
  })`));
  const headerState = () => Object.fromEntries(HEADER_IDS.map(id => {
    const el = document.getElementById(id);
    return [id, el ? { text: el.textContent.trim(), class: el.className, style: el.getAttribute('style') } : null];
  }));
  /** @type {import('./types').Driver} */ const driver = {
    env, answers, state, terminals,
    call,
    setLexical,
    entry: (projectPath, label) => win.eval(`taskLogViews.get(${JSON.stringify(projectPath + '\0' + label)})`),
    snap(label) {
      const popovers = [...document.querySelectorAll('.task-popover')];
      steps.push({
        label,
        popoverCount: popovers.length,
        popoverHtml: popovers.length ? golden.normalizeHtml(must(popovers[0])) : null,
        buttonsHtml: golden.normalizeHtml(must(document.getElementById('golden-buttons')), { inner: true }),
        header: headerState(),
        terminals: [...must(document.getElementById('terminals')).children].map(el => el.className),
        calls: env.fake.take(),
        effects: effects.splice(0),
        state: stateJson(),
        subscriptions: Object.fromEntries(['onTaskOutput', 'onTaskStateChanged', 'onProjectTasksChanged'].map(m => [m, env.fake.listeners(m).length])),
      });
    },
    async projects(cached, all = []) { setLexical('cachedProjects', cached); setLexical('cachedAllProjects', all); },
    async button(p, worktree = false) {
      const button = await call('createProjectTaskButton', p, worktree);
      must(document.getElementById('golden-buttons')).appendChild(button);
      return button;
    },
    /** Opens the popover under a button; its geometry is fixed. */
    async popover(p, anchor) {
      anchor.getBoundingClientRect = () => ({ left: 400, right: 440, top: 100, bottom: 130, width: 40, height: 30 });
      await call('showTaskPopover', p, anchor);
      await driver.tick(1);
    },
    click: selector => env.click(selector),
    pointerdown: selector => env.dispatch(selector, 'pointerdown', {}, 'MouseEvent'),
    emit: (method, ...args) => env.emit(method, ...args),
    tick: ms => env.tick(ms),
    resizeWindow: async () => { await env.run(w => { w.dispatchEvent(new w.Event('resize')); }); await env.tick(20); },
    typeInto: async (index, data) => { must(terminals[index]).dataHandlers.forEach(fn => fn(data)); await env.settle(); },
    resizeTerminal: async (index, cols, rows) => { must(terminals[index]).resizeHandlers.forEach(fn => fn({ cols, rows })); await env.settle(); },
    fitDims(index, dims) { must(must(terminals[index]).addons.find(a => a.__name === 'FitAddon')).dims = dims; },
    openLink: async (index, url) => { invoke(must(must(terminals[index]).addons.find(a => a.__name === 'WebLinksAddon')), 'handler', {}, url); await env.settle(); },
  };
  return { driver, steps };
}

/** @type {Record<string, import('./types').Scenario>} */
const SCENARIOS = {
  'buttons': {
    async run(d) {
      const none = project('/home/demo/none', [], { hasTaskFile: false });
      const empty = project('/home/demo/empty', []);
      const broken = project('/home/demo/broken', [], { taskError: 'Unexpected token } in tasks.json' });
      const one = project('/home/demo/one', [task('dev', { run: run('/home/demo/one', 'dev', 'running') }), task('build')]);
      const two = project('/home/demo/two', [task('a', { run: run('/home/demo/two', 'a', 'running') }), task('b', { run: run('/home/demo/two', 'b', 'running') })]);
      const idle = project('/home/demo/idle', [task('a', { run: run('/home/demo/idle', 'a', 'exited', { exitCode: 0 }) })]);
      const union = { projectPath: SHOP, projectPaths: [SHOP, LIBS], tasks: [], hasTaskFile: true };
      /** @type {HTMLElement[]} */ const buttons = [];
      for (const p of [none, empty, broken, one, two, idle]) buttons.push(await d.button(p));
      buttons.push(await d.button(none, true));
      const unionButton = await d.button(union);
      unionButton.dataset.projectId = 'proj1';
      await d.projects([none, empty, broken, one, two, idle], []);
      d.snap('created');
      d.state.tree = { proj1: { id: 'proj1', pseudo: { projectPath: SHOP, tasks: [task('x', { run: run(LIBS, 'x', 'running') })], hasTaskFile: true } } };
      await d.call('applyTaskRun', run('/home/demo/none', 'new', 'running'));
      d.snap('apply-unknown-task');
      none.tasks.push(task('new'));
      await d.call('applyTaskRun', run('/home/demo/none', 'new', 'running'));
      d.snap('apply-new-run');
      await d.call('applyTaskRun', run('/home/demo/two', 'a', 'exited', { exitCode: 0 }));
      d.snap('count-drops');
      await d.call('applyTaskRun', run(LIBS, 'x', 'running'));
      d.snap('union-button-by-folder');
      await d.call('applyTaskRun', { label: 'no-path' });
      await d.call('applyTaskRun', null);
      d.snap('apply-ignored');
      await d.call('updateTaskButton', buttons[3], null);
      d.snap('update-without-project');
    },
  },
  'popover-states': {
    async run(d) {
      const none = project('/home/demo/none', [], { hasTaskFile: false });
      const empty = project('/home/demo/empty', []);
      const broken = project('/home/demo/broken', [], { taskError: 'Unexpected token } in tasks.json' });
      const all = allStates();
      await d.projects([none, empty, broken, all]);
      for (const [name, p] of Object.entries({ 'no-file': none, 'empty-file': empty, error: broken, 'all-states': all })) {
        const button = await d.button(p);
        await d.popover(p, button);
        d.snap(name);
        await d.call('closeTaskPopover');
        d.snap(`${name}-closed`);
      }
    },
  },
  'popover-multi-folder': {
    async run(d) {
      const multi = multiFolder();
      d.state.tree = { proj1: { id: 'proj1', pseudo: multi } };
      const button = await d.button({ projectPath: SHOP, projectPaths: [SHOP, LIBS, API], tasks: [], hasTaskFile: true });
      button.dataset.projectId = 'proj1';
      await d.popover(multi, button);
      d.snap('opened');
      await d.click('.task-popover-stop-all');
      d.snap('stop-all');
      await d.emit('onTaskStateChanged', run(LIBS, 'pack', 'running'));
      d.snap('state-in-second-folder');
      await d.emit('onTaskStateChanged', run('/home/demo/elsewhere', 'x', 'running'));
      d.snap('state-elsewhere');
    },
  },
  'popover-actions': {
    async run(d) {
      const all = allStates();
      await d.projects([all]);
      d.answers.started[`${SHOP}|build`] = run(SHOP, 'build', 'running');
      d.answers.restarted[`${SHOP}|lint`] = run(SHOP, 'lint', 'running');
      d.answers.runs[`${SHOP}|deploy`] = run(SHOP, 'deploy', 'failed', { exitCode: 1, output: 'boom\r\n' });
      d.answers.runs[`${SHOP}|test`] = run(SHOP, 'test', 'exited', { exitCode: 2, output: 'tests done\r\n' });
      const button = await d.button(all);
      await d.popover(all, button);
      d.snap('opened');
      await d.click(ACTION('build'));
      d.snap('run-idle-task');
      await d.click(ACTION('lint'));
      d.snap('restart-exited-task');
      await d.click(ACTION('dev'));
      d.snap('stop-running-task');
      await d.click(RESTART('dev'));
      d.snap('restart-running-task');
      await d.click(ROW('odd'));
      d.snap('unsupported-row');
      await d.click('.task-popover-stop-all');
      d.snap('stop-all');
      await d.click(`${ROW('deploy')} .task-row-log`);
      d.snap('view-log-of-failed');
      await d.popover(all, button);
      await d.click(ROW('test'));
      d.snap('row-with-run-opens-log');
      await d.popover(all, button);
      await d.click(ROW('all'));
      d.snap('row-without-run-starts-it');
    },
  },
  'popover-live': {
    async run(d) {
      const all = allStates();
      await d.projects([all]);
      const button = await d.button(all);
      await d.popover(all, button);
      d.snap('opened');
      await d.emit('onTaskStateChanged', run(SHOP, 'build', 'running'));
      d.snap('build-started');
      await d.emit('onTaskStateChanged', run(SHOP, 'dev', 'exited', { exitCode: 0 }));
      d.snap('dev-finished');
      await d.emit('onTaskStateChanged', run(SHOP, 'build', 'failed', { exitCode: 3, error: 'Build <broke>' }));
      d.snap('build-failed');
      await d.pointerdown('.task-popover-row');
      d.snap('pointerdown-inside-keeps-it');
      await d.pointerdown('.project-task-btn');
      d.snap('pointerdown-on-anchor-keeps-it');
      await d.pointerdown('#golden-buttons');
      d.snap('pointerdown-outside-closes-it');
      await d.emit('onTaskStateChanged', run(SHOP, 'build', 'stopped'));
      d.snap('state-with-no-popover');
      await d.popover(all, button);
      await d.popover(all, button);
      d.snap('reopened-replaces');
      d.answers.projectTasks[SHOP] = { tasks: [task('fresh')], error: null, hasTaskFile: true };
      await d.emit('onProjectTasksChanged', SHOP);
      d.snap('tasks-changed-closes-popover');
    },
  },
  'log-view': {
    async run(d) {
      const p = project(SHOP, [task('dev', { run: run(SHOP, 'dev', 'running') }), task('build', { run: run(SHOP, 'build', 'exited', { exitCode: 0 }) }), task('lint', { run: run(SHOP, 'lint', 'failed', { exitCode: 1 }) })]);
      await d.projects([p]);
      d.answers.runs[`${SHOP}|dev`] = run(SHOP, 'dev', 'running', { output: 'ready\r\n' });
      d.answers.runs[`${SHOP}|build`] = run(SHOP, 'build', 'exited', { exitCode: 0, output: 'built\r\n' });
      d.answers.runs[`${SHOP}|lint`] = run(SHOP, 'lint', 'failed', { exitCode: 1, output: 'lint failed\r\n' });
      await d.call('showTaskLog', SHOP, 'dev');
      d.snap('dev-opened');
      await d.emit('onTaskOutput', SHOP, 'dev', 'compiled\r\n');
      await d.emit('onTaskOutput', SHOP, 'other', 'ignored');
      d.snap('output-written');
      await d.typeInto(0, 'rs\r');
      await d.resizeTerminal(0, 120, 40);
      await d.openLink(0, 'https://example.com/docs');
      d.snap('input-resize-link');
      await d.tick(20);
      d.snap('fit-ran');
      d.fitDims(0, { cols: 90, rows: 1 });
      await d.call('fitTaskLog', d.entry(SHOP, 'dev'));
      await d.tick(20);
      d.snap('fit-single-row');
      await d.emit('onTaskStateChanged', run(SHOP, 'dev', 'exited', { exitCode: 0 }));
      d.snap('dev-exited');
      await d.click('#terminal-stop-btn');
      d.snap('stop-button-after-exit');
      await d.call('showTaskLog', SHOP, 'build');
      d.snap('build-opened');
      await d.call('showTaskLog', SHOP, 'dev');
      d.snap('dev-reopened-same-output');
      await d.call('showTaskLog', SHOP, 'lint');
      d.snap('lint-opened-failed');
      await d.emit('onTaskStateChanged', run(SHOP, 'lint', 'stopped'));
      d.snap('lint-stopped');
      await d.emit('onTaskStateChanged', run(SHOP, 'dev', 'running'));
      d.snap('other-task-state-ignored');
      await d.click('#terminal-restart-task-btn');
      d.snap('restart-from-header');
      await d.resizeWindow();
      d.snap('window-resized');
      await d.call('leaveTaskLogView');
      d.snap('left');
      await d.click('#terminal-stop-btn');
      await d.click('#terminal-restart-task-btn');
      await d.resizeWindow();
      d.snap('buttons-and-resize-without-task');
    },
  },
  'log-run-stop': {
    async run(d) {
      const p = project(SHOP, [task('dev', { run: run(SHOP, 'dev', 'running') }), task('serve')]);
      await d.projects([p]);
      d.answers.runs[`${SHOP}|dev`] = run(SHOP, 'dev', 'running', { output: 'up\r\n' });
      await d.call('showTaskLog', SHOP, 'dev');
      d.snap('opened');
      d.answers.stopped[`${SHOP}|dev`] = { ok: true };
      d.answers.runs[`${SHOP}|dev`] = run(SHOP, 'dev', 'stopped', { output: 'up\r\n' });
      await d.click('#terminal-stop-btn');
      d.snap('stopped-from-header');
      d.answers.stopped[`${SHOP}|dev`] = { ok: false };
      await d.call('showTaskLog', SHOP, 'dev');
      await d.click('#terminal-stop-btn');
      d.snap('stop-refused');
      d.answers.started[`${SHOP}|serve`] = run(SHOP, 'serve', 'running');
      d.answers.runs[`${SHOP}|serve`] = run(SHOP, 'serve', 'running', { output: 'serving\r\n' });
      await d.call('runProjectTask', SHOP, 'serve');
      d.snap('run-and-show-log');
      d.answers.started[`${SHOP}|serve`] = run(SHOP, 'serve', 'failed', { error: 'port in use', running: false, output: '' });
      d.answers.runs[`${SHOP}|serve`] = run(SHOP, 'serve', 'failed', { error: 'port in use', output: '' });
      await d.call('runProjectTask', SHOP, 'serve');
      d.snap('run-failed-error-written');
      d.answers.started[`${SHOP}|serve`] = run(SHOP, 'serve', 'failed', { error: 'port in use', output: 'port in use!\r\n' });
      d.answers.runs[`${SHOP}|serve`] = run(SHOP, 'serve', 'failed', { error: 'port in use', output: 'port in use!\r\n' });
      await d.call('runProjectTask', SHOP, 'serve');
      d.snap('run-failed-error-already-in-output');
      await d.call('runProjectTask', SHOP, 'serve', { showLog: false });
      d.snap('run-without-log');
      d.answers.restarted[`${SHOP}|serve`] = run(SHOP, 'serve', 'running');
      d.answers.runs[`${SHOP}|serve`] = run(SHOP, 'serve', 'running', { output: 'again\r\n' });
      await d.call('restartProjectTask', SHOP, 'serve');
      d.snap('restart-and-show-log');
      await d.call('restartProjectTask', SHOP, 'serve', { showLog: false });
      d.snap('restart-without-log');
      d.answers.restarted[`${SHOP}|dev`] = null;
      await d.call('restartProjectTask', SHOP, 'dev', { showLog: false });
      d.snap('restart-with-no-run-returned');
    },
  },
  'log-loading-and-errors': {
    async run(d) {
      const p = project(SHOP, [task('dev', { run: run(SHOP, 'dev', 'running') })]);
      await d.projects([p]);
      // Output that arrives while the retained output loads is queued, then appended when the
      // retained output does not already end with it.
      /** @type {(value: unknown) => void} */ let release = () => {};
      /** @type {Promise<unknown>} */ const gate = new Promise(resolve => { release = resolve; });
      d.env.fake.setResult('getTaskRun', () => gate);
      const opening = d.call('showTaskLog', SHOP, 'dev');
      await d.env.settle();
      await d.emit('onTaskOutput', SHOP, 'dev', 'queued-1\r\n');
      await d.emit('onTaskOutput', SHOP, 'dev', 'queued-2\r\n');
      d.snap('loading-queues-output');
      release(run(SHOP, 'dev', 'running', { output: 'old\r\nqueued-1\r\n' }));
      await opening;
      d.snap('loaded-with-queue-merged');
      await d.call('showTaskLog', SHOP, 'dev');
      d.snap('reopened-same-mirror-no-reset');
      d.env.fake.setResult('getTaskRun', () => Promise.reject(new Error('gone <away>')));
      await d.call('showTaskLog', SHOP, 'broken');
      d.snap('retained-output-cannot-load');
      d.env.fake.setResult('getTaskRun', () => Promise.resolve(null));
      await d.call('showTaskLog', SHOP, 'nothing');
      d.snap('no-run-at-all');
    },
  },
  'webgl-fails': {
    webglThrows: true,
    async run(d) {
      d.answers.runs[`${SHOP}|dev`] = run(SHOP, 'dev', 'running', { output: 'x\r\n' });
      await d.call('showTaskLog', SHOP, 'dev');
      d.snap('opened-without-webgl');
    },
  },
  'hydrate': {
    async run(d) {
      const a = project(SHOP, []);
      const b = project(LIBS, []);
      const c = project('/home/demo/unlisted', [task('x')]);
      d.answers.tasksFor[SHOP] = { tasks: [task('dev')], error: null, hasTaskFile: true };
      d.answers.tasksFor[LIBS] = { tasks: null, error: 'bad json', hasTaskFile: 1 };
      d.answers.tasksFor[API] = { tasks: [task('api')] };
      await d.call('hydrateProjectTasks', [[a], [b, c]], [API, SHOP]);
      d.snap('hydrated');
      d.state.hydrated = { a: a.tasks.map(t => t.label), b: [b.tasks.length, b.taskError, b.hasTaskFile], c: [c.tasks, c.taskError, c.hasTaskFile] };
      await d.call('hydrateProjectTasks', [], []);
      d.answers.failList = true;
      Reflect.set(a, 'tasks', ['kept']);
      await d.call('hydrateProjectTasks', [[a]]);
      d.snap('list-fails-nothing-changes');
      await d.projects([a, b]);
      const found = await d.call('findProject', LIBS);
      const fromMap = await d.call('findProject', API);
      const nothing = await d.call('findProject', '/nope');
      d.state.found = [found && found.projectPath, fromMap && [fromMap.projectPath, fromMap.tasks.length, fromMap.taskError, fromMap.hasTaskFile], nothing];
      d.state.counts = [await d.call('runningTaskCount', null), await d.call('runningTaskCount', { tasks: [{ run: { running: true } }, {}] })];
      d.snap('lookups');
    },
  },
  'tasks-changed': {
    async run(d) {
      const p = project(SHOP, [task('old')]);
      await d.projects([p], []);
      d.answers.projectTasks[SHOP] = { tasks: [task('new')], error: null, hasTaskFile: true };
      await d.emit('onProjectTasksChanged', SHOP);
      d.snap('rehydrated');
      d.answers.projectTasks[SHOP] = { tasks: [], error: 'broken file', hasTaskFile: false };
      await d.emit('onProjectTasksChanged', SHOP);
      d.snap('error-file');
      d.answers.projectTasks[LIBS] = { tasks: [task('lib')] };
      await d.emit('onProjectTasksChanged', LIBS);
      d.snap('folder-no-project');
      d.answers.failList = true;
      await d.emit('onProjectTasksChanged', SHOP);
      d.snap('list-fails');
    },
  },
  'restore': {
    sessionStorage: { activeTaskView: JSON.stringify({ projectPath: SHOP, label: 'dev' }) },
    async run(d) {
      const p = project(SHOP, [task('dev', { run: run(SHOP, 'dev', 'running') })]);
      await d.projects([p]);
      d.answers.runs[`${SHOP}|dev`] = run(SHOP, 'dev', 'running', { output: 'back\r\n' });
      await d.call('restoreActiveTaskView');
      d.snap('restored');
      await d.call('leaveTaskLogView');
      d.setLexical('activeSessionId', 's1');
      await d.call('restoreActiveTaskView');
      d.snap('with-active-session-does-nothing');
      d.setLexical('activeSessionId', null);
      d.env.window.sessionStorage.setItem('activeTaskView', JSON.stringify({ projectPath: SHOP, label: 'gone' }));
      await d.call('restoreActiveTaskView');
      d.snap('unknown-task-does-nothing');
      d.env.window.sessionStorage.setItem('activeTaskView', '{broken');
      await d.call('restoreActiveTaskView');
      d.env.window.sessionStorage.setItem('activeTaskView', JSON.stringify({ projectPath: SHOP }));
      await d.call('restoreActiveTaskView');
      d.snap('bad-saved-value');
      d.env.window.sessionStorage.removeItem('activeTaskView');
      await d.call('restoreActiveTaskView');
      d.snap('nothing-saved');
    },
  },
};

/** Runs one scenario on a fresh page and returns what the golden file holds. @param {string} name */
async function runScenario(name) {
  const scenario = SCENARIOS[name];
  const answers = createAnswers();
  const page = await loadTaskRunnerPage({
    results: answers.results, sessionStorage: scenario.sessionStorage, webglThrows: scenario.webglThrows,
  });
  const env = withView(page.env, () => page.env.document, fn => fn());
  const { driver, steps } = createDriver({ ...page, env }, answers);
  try {
    // The subscriptions and listeners the runner makes when it loads.
    driver.snap('loaded');
    await scenario.run(driver);
    driver.snap('end');
    if (page.env.errors.length) throw page.env.errors[0];
    return { steps, extra: driver.state.hydrated ? { hydrated: driver.state.hydrated, found: driver.state.found, counts: driver.state.counts } : undefined };
  } finally {
    page.env.close();
  }
}

module.exports = { SCENARIOS, runScenario };
