// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What stopped-session.test.js and stopped-session-earlier.test.js share.

const srcPaths = require('../../testing/paths');
const vm = require('node:vm');

const earlierMessages = require(srcPaths.file('public/earlier-messages'));
const { transcriptScript } = require('../../testing/transcript-classic');
const plain = (value) => JSON.parse(JSON.stringify(value));
const settle = () => new Promise((resolve) => setImmediate(resolve));
const ROW_PX = 100;

function element() {
  const listeners = {};
  return {
    style: {},
    hidden: false,
    disabled: false,
    textContent: '',
    title: '',
    classList: { add() {}, remove() {}, toggle() {} },
    setAttribute() {},
    setPointerCapture() {},
    addEventListener(name, fn) {
      listeners[name] ||= [];
      listeners[name].push(fn);
    },
    removeEventListener(name, fn) {
      listeners[name] = (listeners[name] || []).filter((other) => other !== fn);
    },
    fire(name, event = {}) {
      for (const fn of listeners[name] || []) fn({ button: 0, pointerId: 1, detail: 1, clientY: 0, preventDefault() {}, stopPropagation() {}, ...event });
    },
  };
}

/** The messages' scrolling body: each entry is ROW_PX tall. */
function scrollingBody() {
  let html = '';
  // The accessors themselves, which Object.assign would read instead.
  return Object.defineProperties(
    element(),
    Object.getOwnPropertyDescriptors({
      rows: [],
      scrollTop: 0,
      get scrollHeight() {
        return this.rows.length * ROW_PX;
      },
      get innerHTML() {
        return html;
      },
      set innerHTML(value) {
        html = value;
        this.rows = [];
      },
      appendChild(row) {
        this.rows.push(row);
      },
      /** Each row where it is on screen, as the viewer measures it. */
      get children() {
        return this.rows.map((_row, i) => ({ getBoundingClientRect: () => ({ top: i * ROW_PX - this.scrollTop, height: ROW_PX }) }));
      },
      getBoundingClientRect: () => ({ top: 0, height: ROW_PX }),
      querySelectorAll: () => [],
    }),
  );
}

// The viewer and the panel are a large bundle (React with them). Evaluated in a
// new vm context for every page, under load the many evaluations meet a V8 GC
// crash (SIGSEGV in ClearStaleLeftTrimmedPointerVisitor during
// vm.runInContext, Node 24): the file died without a failing test. So the
// bundle is evaluated once, in one context, and each page puts its globals
// there and installs the modules again, which starts them over (their state
// reset, their globals published, the new document bound), as a new page does.
// A new page replaces the previous one: a test is done with a page before it makes another.
const INSTALL = ['installTranscript', 'installStoppedSession'];
let shared = null;

/** The context with this page's globals (the previous page's replaced). */
function sandbox(globals) {
  if (!shared) shared = vm.createContext({});
  // A getter the viewer defined on the previous page's window; the new page sets its own value.
  delete shared.jsonlSearch;
  Object.assign(shared, globals);
  shared.window = shared;
  return shared;
}

/** Load the modules into the context the first time, install them again after. */
function load(context) {
  if (context.__axTranscriptModules) vm.runInContext(INSTALL.map((name) => `__axTranscriptModules.default.${name}();`).join('\n'), context);
  else vm.runInContext(transcriptScript({ install: INSTALL }), context);
}

/**
 * The page with the viewer. `live`: the sessions main says are running;
 * `open`: the terminals in this window ({ id: closed }). `calls` records what happened.
 */
function page({ live = [], open = {}, tail, before, openResult, unarchive = true, canFork = true } = {}) {
  const calls = [];
  const elements = new Map();
  const byId = (id) => {
    if (!elements.has(id)) elements.set(id, element());
    return elements.get(id);
  };
  const context = sandbox({
    console,
    Map,
    Set,
    Math,
    Promise,
    // The rows here have their height at once: nothing moves in the next frames.
    requestAnimationFrame: () => 0,
    ...earlierMessages,
    document: { getElementById: byId, querySelectorAll: () => [], querySelector: (selector) => (selector.startsWith('#') ? byId(selector.slice(1)) : null), createElement: element, addEventListener() {} },
    activeSessionId: null,
    activePtyIds: new Set(),
    jsonlSearch: null,
    openSessions: new Map(Object.entries(open).map(([id, closed]) => [id, { closed }])),
    sessionMap: new Map(),
    placeholder: element(),
    terminalArea: element(),
    jsonlViewer: element(),
    jsonlViewerTitle: element(),
    jsonlViewerSessionId: element(),
    jsonlViewerBody: scrollingBody(),
    hideAllViewers() {},
    setActiveSession(id) {
      context.activeSessionId = id;
    },
    clearNotifications: (id) => calls.push(['read', id]),
    escapeHtml: (text) => text,
    cliCanFork: () => canFork,
    openSession: async (session, options) => {
      calls.push(['open', session.sessionId, options]);
      return openResult;
    },
    unarchiveSession: async (session) => {
      calls.push(['unarchive', session.sessionId]);
      if (unarchive) session.archived = 0;
      return unarchive;
    },
    showResumeSessionDialog: (session, resume) => {
      calls.push(['dialog', session.sessionId]);
      resume(session, { model: 'x' });
    },
    forkSessionInPlace: (session) => calls.push(['fork', session.sessionId]),
  });
  context.api = {
    getActiveSessions: async () => {
      calls.push(['ask']);
      return live;
    },
    readSessionEnd: async (id, count) => {
      calls.push(['end', id, count]);
      return tail || { entries: ['m1'], before: 0, earlier: 0 };
    },
    readSessionBefore: async (...args) => {
      calls.push(['before', ...args]);
      return before(...args);
    },
    readSessionJsonl: async (id) => {
      calls.push(['all', id]);
      return { entries: ['all'] };
    },
  };
  // The message viewer and the panel (TypeScript): they publish their functions on the window, as the scripts did.
  load(context);
  // The viewer draws its entries with React; here the entries are small stand-ins (a row each, as the stub did for renderJsonlEntry).
  // (through the viewer's test seam, R23: it was looked up as the page global renderJsonlEntries)
  context.__axTranscriptModules.default.viewerSeams.renderEntries = (entries) => {
    context.jsonlViewerBody.innerHTML = '';
    let rendered = 0;
    for (const entry of entries) {
      context.jsonlViewerBody.appendChild({ text: entry });
      rendered++;
    }
    if (rendered === 0) context.jsonlViewerBody.innerHTML = '<div class="plans-empty">No messages found in this session.</div>';
  };
  // Its one-line messages (loading, an error) are React too; here, text in the stand-in.
  context.__axTranscriptModules.default.viewerSeams.setBodyMessage = (text) => {
    // eslint-disable-next-line no-unsanitized/property -- a stand-in object, not an element: nothing is parsed as HTML
    context.jsonlViewerBody.innerHTML = `<div class="plans-empty">${text}</div>`;
  };
  const shown = () => context.jsonlViewerBody.rows.map((row) => row.text);
  return { context, calls, byId, shown, did: (name) => calls.filter((call) => call[0] === name).map(plain) };
}

const stopped = (extra = {}) => ({ sessionId: 's1', name: 'Login work', projectPath: '/demo', runtime: 'claude', ...extra });

// --- Earlier messages ---

const withEarlier = { tail: { entries: ['m31'], before: 30, earlier: 25 }, before: () => ({ entries: ['m29', 'm30'], before: 28, earlier: 15 }) };

module.exports = { earlierMessages, settle, ROW_PX, page, stopped, withEarlier };
