// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The fake page that test/git-graph-dialogs*.test.js opens the dialogs of the Git Graph on.
const srcPaths = require('../../testing/paths');

// --- The module under test ---
//
// escapeHtml/escapeAttr are the real ui/utils functions the module imports (a
// security test here must fail the moment the real escaping logic regresses):
// escapeHtml builds a div, sets its textContent and reads its innerHTML, which
// the fake DOM below answers for a div that holds only text.
const dialogs = require(srcPaths.file('src/renderer/views/git-graph/dialogs/dialogs.ts'));

// views/git-graph/dialogs/dialogs.ts (the former git-graph-dialogs.js) builds
// real DOM via document.createElement/innerHTML/querySelector. This file
// carries its own small, purpose-built fake DOM — just the handful of
// operations the dialogs actually use
// (createElement, innerHTML parsing, #id/.class/.class:checked selectors,
// value/checked/hidden fields, and a document-level keydown dispatcher for
// the Enter/Escape/IME-composition handling under test).

const VOID_TAGS = new Set(['input', 'br', 'hr', 'img']);

// The tokens of the markup, each read where the one before it ended.
const COMMENT = /<!--[\s\S]*?-->/y;
const CLOSE_TAG = /<\/([a-zA-Z0-9]+)\s*>/y;
const OPEN_NAME = /<([a-zA-Z0-9]+)/y;
const ATTR_NAME = /\s+([a-zA-Z0-9_-]+)/y;
const ATTR_VALUE = /=("[^"]*"|'[^']*'|[^\s>]+)/y;
const TAG_END = /\s*(\/)?>/y;
const TEXT = /[^<]+/y;

function matchAt(pattern, html, at) {
  pattern.lastIndex = at;
  return pattern.exec(html);
}

/** The start tag at `at`, or null when what is there is no whole tag. */
function readOpenTag(html, at) {
  const name = matchAt(OPEN_NAME, html, at);
  if (!name) return null;
  const attrs = {};
  let next = OPEN_NAME.lastIndex;
  for (let attr = matchAt(ATTR_NAME, html, next); attr; attr = matchAt(ATTR_NAME, html, next)) {
    next = ATTR_NAME.lastIndex;
    const value = matchAt(ATTR_VALUE, html, next);
    if (value) next = ATTR_VALUE.lastIndex;
    attrs[attr[1]] = value ? value[1].replace(/^["']|["']$/g, '') : '';
  }
  const end = matchAt(TAG_END, html, next);
  if (!end) return null;
  return { tag: name[1].toLowerCase(), attrs, selfClosed: !!end[1], next: TAG_END.lastIndex };
}

/** The element that is open after `</tag>`. */
function closeTag(stack, tag, node) {
  for (let i = stack.length - 1; i >= 0; i--) {
    if (stack[i].tag === tag) {
      stack.length = i;
      return stack[i - 1] || stack[0];
    }
  }
  return node;
}

function ggParseHtml(html) {
  const root = { tag: '#root', attrs: {}, children: [], parent: null };
  let node = root;
  const stack = [root];
  let at = 0;
  while (at < html.length) {
    if (matchAt(COMMENT, html, at)) {
      at = COMMENT.lastIndex;
      continue;
    }
    const close = matchAt(CLOSE_TAG, html, at);
    if (close) {
      node = closeTag(stack, close[1].toLowerCase(), node);
      at = CLOSE_TAG.lastIndex;
      continue;
    }
    const open = readOpenTag(html, at);
    if (open) {
      const el = { tag: open.tag, attrs: open.attrs, children: [], parent: node };
      node.children.push(el);
      if (!(open.selfClosed || VOID_TAGS.has(open.tag))) {
        stack.push(el);
        node = el;
      }
      at = open.next;
      continue;
    }
    const text = matchAt(TEXT, html, at);
    if (text) node.children.push({ tag: '#text', text: text[0], attrs: {}, children: [], parent: node });
    at = text ? TEXT.lastIndex : at + 1;
  }
  return root;
}

function collectText(node) {
  return node.children.map((c) => (c.tag === '#text' ? c.text : collectText(c))).join('');
}

function ggMatchesToken(node, token) {
  if (node.tag === '#text') return false;
  let checkedOnly = false;
  if (token.endsWith(':checked')) {
    checkedOnly = true;
    token = token.slice(0, -':checked'.length);
  }
  let ok;
  if (token.startsWith('#')) ok = node.attrs.id === token.slice(1);
  else if (token.startsWith('.')) ok = (node.attrs.class || '').split(/\s+/).includes(token.slice(1));
  else ok = node.tag === token;
  if (ok && checkedOnly) ok = !!wrapEl(node).checked;
  return ok;
}

function ggQuerySelectorAll(root, selector) {
  const tokens = selector.split(',').map((s) => s.trim());
  const results = [];
  (function walk(node) {
    for (const child of node.children) {
      if (child.tag === '#text') continue;
      if (tokens.some((t) => ggMatchesToken(child, t))) results.push(wrapEl(child));
      walk(child);
    }
  })(root);
  return results;
}

function wrapEl(node) {
  if (node._wrapped) return node;
  node._wrapped = true;
  node.tagName = node.tag.toUpperCase();
  node._hidden = 'hidden' in node.attrs;
  node._disabled = 'disabled' in node.attrs;
  node._checked = 'checked' in node.attrs;
  if (node.tag === 'select') {
    const selectedOpt = node.children.find((c) => c.tag === 'option' && 'selected' in c.attrs);
    const firstOpt = node.children.find((c) => c.tag === 'option');
    node._value = firstOpt ? firstOpt.attrs.value : '';
    if (selectedOpt) node._value = selectedOpt.attrs.value;
  } else if (node.tag === 'textarea') {
    node._value = collectText(node);
  } else {
    node._value = node.attrs.value !== undefined ? node.attrs.value : '';
  }
  Object.defineProperty(node, 'value', {
    get() {
      return node._value;
    },
    set(v) {
      node._value = v;
    },
    configurable: true,
  });
  Object.defineProperty(node, 'checked', {
    get() {
      return node._checked;
    },
    set(v) {
      node._checked = !!v;
    },
    configurable: true,
  });
  Object.defineProperty(node, 'hidden', {
    get() {
      return node._hidden;
    },
    set(v) {
      node._hidden = !!v;
    },
    configurable: true,
  });
  Object.defineProperty(node, 'disabled', {
    get() {
      return node._disabled;
    },
    set(v) {
      node._disabled = !!v;
    },
    configurable: true,
  });
  Object.defineProperty(node, 'className', {
    get() {
      return node.attrs.class || '';
    },
    set(v) {
      node.attrs.class = v;
    },
    configurable: true,
  });
  Object.defineProperty(node, 'textContent', {
    get() {
      return collectText(node);
    },
    set(v) {
      node.children = [{ tag: '#text', text: v, attrs: {}, children: [], parent: node }];
    },
    configurable: true,
  });
  node.setAttribute = (name, value) => {
    node.attrs[name] = String(value);
  };
  node.getAttribute = (name) => (name in node.attrs ? node.attrs[name] : null);
  node.appendChild = (child) => {
    child.parent = node;
    node.children.push(child);
    return child;
  };
  node.remove = () => {
    if (node.parent) node.parent.children = node.parent.children.filter((c) => c !== node);
  };
  node.focus = () => {};
  node.select = () => {};
  node.addEventListener = () => {};
  node.querySelector = (sel) => ggQuerySelectorAll(node, sel)[0] || null;
  node.querySelectorAll = (sel) => ggQuerySelectorAll(node, sel);
  // A div that only holds text reads back escaped (what escapeHtml, the real
  // ui/utils one, takes from `div.textContent = text; div.innerHTML`).
  Object.defineProperty(node, 'innerHTML', {
    get() {
      if (!node.children.every((c) => c.tag === '#text')) return '';
      return collectText(node).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    },
    set(html) {
      const parsed = ggParseHtml(html);
      node.children = parsed.children;
      for (const c of node.children) c.parent = node;
    },
    configurable: true,
  });
  return node;
}

function makeFakeDocument() {
  const listeners = { keydown: [] };
  const bodyNode = wrapEl({ tag: 'body', attrs: {}, children: [], parent: null });
  return {
    createElement(tag) {
      return wrapEl({ tag: tag.toLowerCase(), attrs: {}, children: [], parent: null });
    },
    body: bodyNode,
    documentElement: { dataset: {} },
    addEventListener(type, handler) {
      listeners[type] = listeners[type] || [];
      listeners[type].push(handler);
    },
    removeEventListener(type, handler) {
      listeners[type] = (listeners[type] || []).filter((h) => h !== handler);
    },
    _dispatchKeydown(evt) {
      const e = { stopPropagation() {}, preventDefault() {}, ...evt };
      for (const h of listeners.keydown.slice()) h(e);
    },
    _keydownListenerCount() {
      return listeners.keydown.length;
    },
  };
}

// What the Git Graph asks of the page goes through page-deps.ts: the stubs a test puts on `global` are heard.
require('../../testing/page-deps').bindPageDeps(require(srcPaths.file('src/renderer/views/git-graph/page-deps.ts')).pageDeps);
require(srcPaths.file('src/renderer/app/wire/git-graph.ts')).wireGitGraph();

function setup(overrides = {}) {
  global.document = makeFakeDocument();
  // gitGraphConfirmDestructive is an in-app Cancel/Continue dialog (never a
  // native confirm()), so it opens through the very same document.body
  // this fake DOM already tracks — auto-answer it the instant it appears,
  // the same "confirm: () => true/false" shape these tests used before that
  // helper stopped being a thin wrapper around window.confirm.
  const shouldConfirm = overrides.confirm ? overrides.confirm() : true;
  const realAppendChild = global.document.body.appendChild;
  global.document.body.appendChild = (child) => {
    const result = realAppendChild(child);
    const confirmDialog = child.querySelector && child.querySelector('.gg-confirm-dialog');
    if (confirmDialog) {
      // gitGraphConfirmDestructive wires each button's onclick only *after*
      // this same appendChild call returns (matching gitGraphOpenDialog's own
      // append-then-wire order) — defer to the next microtask so the click
      // lands once that handler actually exists.
      Promise.resolve().then(() => {
        const selector = shouldConfirm ? '.add-project-add-btn' : '.add-project-cancel-btn';
        confirmDialog.querySelector(selector).onclick();
      });
    }
    return result;
  };
  const runCalls = [];
  global.window = {
    api: {
      runGitGraphAction: async (projectId, folderPath, actionId, params) => {
        runCalls.push({ projectId, folderPath, actionId, params });
        const handler = overrides.runGitGraphAction;
        return handler ? handler({ projectId, folderPath, actionId, params }, runCalls.length) : { ok: true };
      },
    },
  };
  dialogs.gitGraphCheckoutAlwaysAccept.clear();
  return { runCalls };
}

// Some declined-collision-retry paths never resolve the dialog's outer
// Promise (the dialog stays open for the user to retry), so tests that need
// to observe UI state mutated *after* the internal action-call microtask
// chain settles flush past it with a macrotask tick instead of awaiting a
// Promise that would otherwise hang forever.
function flushAsync() {
  return new Promise((resolve) => setImmediate(resolve));
}

function openDialogNode() {
  const overlay = global.document.body.children[global.document.body.children.length - 1];
  return overlay.querySelector('.gg-dialog');
}

// --- Escaping: every dialog body built from a raw template literal (not one
// of the gitGraphField*/gitGraphFieldRemoteList helpers, which already run
// user data through escapeHtml/escapeAttr themselves) must still escape a
// ref/stash/path name before it reaches innerHTML. A real remote can hand
// back a branch name containing '<'/'>' (git's ref-name rules don't forbid
// them), and a stash message or file path is arbitrary text — each of these
// dialogs is reachable with such a value. The malicious payload doubles as
// proof the fake DOM's HTML parser (ggParseHtml, same regex-based parsing a
// real innerHTML assignment does) would have turned it into a live <img>
// with an onerror handler had it not been escaped.

const GG_XSS_PAYLOAD = '<img src=x onerror=alert(1)>"\'&';

// The commit dialog asks the page through git-changes/page-deps.ts: the stubs setup() puts on the window are heard.
require('../../testing/page-deps').bindPageDeps(require(srcPaths.file('src/renderer/views/git-changes/page-deps.ts')).pageDeps, () => global.window);
require(srcPaths.file('src/renderer/app/wire/git-changes.ts')).wireGitChanges();

module.exports = { collectText, setup, flushAsync, openDialogNode, GG_XSS_PAYLOAD };
