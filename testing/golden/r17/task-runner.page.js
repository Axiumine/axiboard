// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
'use strict';
// The page the task runner runs on in the golden tests (R17): index.html's
// markup without its scripts, the page globals task-runner reads (app.js's
// elements and lists, the helpers of projects-view.js and the sidebar, recorded
// by name instead of run), a fake xterm that records what is done to it, and
// the task runner itself: its TypeScript module (src/renderer/views/task-runner)
// as a classic build that publishes the same globals (testing/renderer-classic.js).
// The goldens were captured from the classic script task-runner.js before it
// was deleted (commit 13985c6e: this page with `fs.readFileSync` of the script in
// place of moduleScript()).
const vm = require('node:vm');
const golden = require('../index.js');


const NOW = Date.UTC(2026, 0, 15, 10, 30, 0);

/** A short, stable description of a value for the effects log. */
function describe(value, depth = 0) {
  if (value === null || value === undefined) return value === undefined ? '(undefined)' : null;
  if (typeof value === 'function') return '[fn]';
  if (typeof value !== 'object') return value;
  if (typeof value.nodeType === 'number') {
    if (value.nodeType !== 1) return `#node${value.nodeType}`;
    const cls = value.getAttribute('class');
    return `<${value.tagName.toLowerCase()}${value.id ? '#' + value.id : ''}${cls ? '.' + cls.trim().split(/\s+/).join('.') : ''}>`;
  }
  if (depth > 3) return '[deep]';
  if (Array.isArray(value)) return value.map(v => describe(v, depth + 1));
  const out = {};
  for (const key of Object.keys(value).sort()) out[key] = describe(value[key], depth + 1);
  return out;
}

/**
 * The page globals as lexical consts and lets of one classic script, as app.js
 * declares them (the module reads them by their bare names).
 */
const APP_GLOBALS = `
const terminalsEl = document.getElementById('terminals');
const placeholder = document.getElementById('placeholder');
const gridViewer = document.getElementById('grid-viewer');
const terminalHeader = document.getElementById('terminal-header');
const terminalHeaderName = document.getElementById('terminal-header-name');
const terminalHeaderId = document.getElementById('terminal-header-id');
const terminalHeaderStatus = document.getElementById('terminal-header-status');
const terminalHeaderShell = document.getElementById('terminal-header-shell');
const terminalStopBtn = document.getElementById('terminal-stop-btn');
const isMac = false;
let activeSessionId = null;
let cachedProjects = [];
let cachedAllProjects = [];
`;

/** The source of the page's terminal globals (zoom, colours) as a classic script. */
function terminalGlobalsScript() {
  return require('../../terminal-classic').terminalScript({ install: ['installTerminalZoom', 'installTerminalThemes'] });
}

/** The module as a classic script: names for the context, then the install. */
function moduleScript() {
  return require('../../renderer-classic').legacyScript('task-runner.js');
}

/**
 * The task runner on its page.
 * @param {{ results?: Record<string, unknown>, sessionStorage?: Record<string, string>, localStorage?: Record<string, string>, webglThrows?: boolean }} [opts]
 */
async function loadTaskRunnerPage(opts = {}) {
  const html = golden.legacyPageHtml('index').replace('</body>', '<div id="golden-buttons"></div></body>');
  /** @type {unknown[]} */
  const effects = [];
  const note = (...entry) => { effects.push(entry.map(v => describe(v))); };
  const state = { webglThrows: !!opts.webglThrows };

  // xterm and its addons: fakes that log what is done to them.
  let terminalCount = 0;
  /** @type {any[]} */
  const terminals = [];
  class FakeAddon {
    constructor(name) { this.__name = name; }
    activate() {}
    dispose() { note(`${this.__name}.dispose`); }
  }
  class FitAddonImpl extends FakeAddon {
    constructor() { super('FitAddon'); this.dims = { cols: 100, rows: 30 }; }
    proposeDimensions() { note('FitAddon.proposeDimensions'); return this.dims; }
    fit() { note('FitAddon.fit'); }
  }
  class WebLinksAddonImpl extends FakeAddon {
    constructor(handler) { super('WebLinksAddon'); this.handler = handler; }
  }
  class UnicodeAddonImpl extends FakeAddon {
    constructor() { super('UnicodeGraphemesAddon'); }
  }
  class WebglAddonImpl extends FakeAddon {
    constructor() {
      super('WebglAddon');
      if (state.webglThrows) throw new Error('no webgl');
      this.lossHandlers = [];
    }
    onContextLoss(fn) { this.lossHandlers.push(fn); return { dispose() {} }; }
  }
  class FakeTerminal {
    constructor(options) {
      this.id = ++terminalCount;
      this.options = options;
      const id = this.id;
      this.unicode = { set activeVersion(v) { note(`Terminal#${id}.unicode.activeVersion`, v); } };
      this.dataHandlers = [];
      this.resizeHandlers = [];
      this.addons = [];
      terminals.push(this);
      note(`Terminal#${this.id}.new`, options);
    }
    loadAddon(addon) {
      this.addons.push(addon);
      note(`Terminal#${this.id}.loadAddon`, addon.__name || '(addon)');
      if (typeof addon.activate === 'function') addon.activate(this);
    }
    open(element) { this.element = element; note(`Terminal#${this.id}.open`, element); }
    write(data) { note(`Terminal#${this.id}.write`, data); }
    reset() { note(`Terminal#${this.id}.reset`); }
    focus() { note(`Terminal#${this.id}.focus`); }
    resize(cols, rows) { note(`Terminal#${this.id}.resize`, cols, rows); }
    scrollToBottom() { note(`Terminal#${this.id}.scrollToBottom`); }
    dispose() { note(`Terminal#${this.id}.dispose`); }
    onData(fn) { this.dataHandlers.push(fn); return { dispose() {} }; }
    onResize(fn) { this.resizeHandlers.push(fn); return { dispose() {} }; }
  }

  const stubs = {
    setActiveSession: id => { note('setActiveSession', id); },
    hideViewerPanels: () => { note('hideViewerPanels'); },
    onTaskLogShown: () => { note('onTaskLogShown'); },
    refreshSidebar: (...args) => { note('refreshSidebar', ...args); },
    updateProjectTaskIndicators: path => { note('updateProjectTaskIndicators', path); },
    pathBasename: p => String(p).replace(/[\\/]+$/, '').split(/[\\/]/).pop(),
    shortProjectPath: p => String(p).replace('/home/demo', '~'),
    findTreeProject: id => { note('findTreeProject', id); return (state.tree || {})[id] || null; },
    taskPseudoProject: node => { note('taskPseudoProject', node.id); return node.pseudo; },
    Terminal: FakeTerminal,
    FitAddon: { FitAddon: FitAddonImpl },
    WebLinksAddon: { WebLinksAddon: WebLinksAddonImpl },
    UnicodeGraphemesAddon: { UnicodeGraphemesAddon: UnicodeAddonImpl },
    WebglAddon: { WebglAddon: WebglAddonImpl },
  };

  const env = golden.createEnv({
    html, results: opts.results || {}, time: NOW,
    sessionStorage: opts.sessionStorage, localStorage: opts.localStorage,
    globals: stubs,
  });
  const context = env.dom.getInternalVMContext();
  new vm.Script(terminalGlobalsScript(), { filename: 'terminal-globals.js' }).runInContext(context);
  new vm.Script(APP_GLOBALS, { filename: 'app-globals.js' }).runInContext(context);
  new vm.Script(moduleScript(), { filename: 'task-runner-module.js' }).runInContext(context);
  await env.settle();
  return { env, effects, note, terminals, state };
}

module.exports = { loadTaskRunnerPage, NOW, describe };
