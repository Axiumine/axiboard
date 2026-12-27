// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
'use strict';
// The driver of the task runner's scenarios (task-runner.scenarios.js): its steps and what each one records.
const golden = require('../index.js');
const { caller, invoke, must } = require('./call.ts');

const HEADER_IDS = ['terminal-header', 'terminal-header-name', 'terminal-header-id', 'terminal-header-status', 'terminal-header-shell', 'terminal-header-pty-title', 'terminal-stop-btn', 'terminal-restart-task-btn', 'placeholder', 'grid-viewer'];

/** The driver of one scenario on a loaded page; its steps are in `steps`. @param {import('./types').TaskRunnerPage<import('../types').Env>} page @param {import('./types').Answers} answers */
function createDriver(page, answers) {
  const { env, effects, terminals, state } = page;
  /** @type {import('./types').TaskWindow} */ const win = env.window;
  const document = env.document;
  /** @type {object[]} */ const steps = [];
  const call = caller(env);
  /** @type {import('./types').Driver['setLexical']} */ const setLexical = (name, value) => {
    win.eval(`(v) => { ${name} = v; }`)(value);
  };
  /** @type {() => unknown} */ const stateJson = () =>
    JSON.parse(
      win.eval(`JSON.stringify({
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
  })`),
    );
  const headerState = () =>
    Object.fromEntries(
      HEADER_IDS.map((id) => {
        const el = document.getElementById(id);
        return [id, el ? { text: el.textContent.trim(), class: el.className, style: el.getAttribute('style') } : null];
      }),
    );
  /** @type {import('./types').Driver} */ const driver = {
    env,
    answers,
    state,
    terminals,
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
        terminals: [...must(document.getElementById('terminals')).children].map((el) => el.className),
        calls: env.fake.take(),
        effects: effects.splice(0),
        state: stateJson(),
        subscriptions: Object.fromEntries(['onTaskOutput', 'onTaskStateChanged', 'onProjectTasksChanged'].map((m) => [m, env.fake.listeners(m).length])),
      });
    },
    async projects(cached, all = []) {
      setLexical('cachedProjects', cached);
      setLexical('cachedAllProjects', all);
    },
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
    click: (selector) => env.click(selector),
    pointerdown: (selector) => env.dispatch(selector, 'pointerdown', {}, 'MouseEvent'),
    emit: (method, ...args) => env.emit(method, ...args),
    tick: (ms) => env.tick(ms),
    resizeWindow: async () => {
      await env.run((w) => {
        w.dispatchEvent(new w.Event('resize'));
      });
      await env.tick(20);
    },
    typeInto: async (index, data) => {
      must(terminals[index]).dataHandlers.forEach((fn) => fn(data));
      await env.settle();
    },
    resizeTerminal: async (index, cols, rows) => {
      must(terminals[index]).resizeHandlers.forEach((fn) => fn({ cols, rows }));
      await env.settle();
    },
    fitDims(index, dims) {
      must(must(terminals[index]).addons.find((a) => a.__name === 'FitAddon')).dims = dims;
    },
    openLink: async (index, url) => {
      invoke(must(must(terminals[index]).addons.find((a) => a.__name === 'WebLinksAddon')), 'handler', {}, url);
      await env.settle();
    },
  };
  return { driver, steps };
}

module.exports = { createDriver };
