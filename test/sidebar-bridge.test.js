// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// One page, two windows (public/sidebar-bridge.js; views/sidebar/two-windows.ts). Since R21b part 2 the bridge
// patches nothing: it knows the sidebar's window and where the user last pressed. What its patches did is done by
// views/sidebar/page-lookups.ts and ui/overlay-target.ts (their tests: views/sidebar/overlays-*.test.tsx and the
// goldens of testing/golden/r21).
const srcPaths = require('../testing/paths');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { createSidebarBridge } = require(srcPaths.file('public/sidebar-bridge'));

/** A window and its document, enough for the bridge: events, lookups and a body. */
function fakeWindow(name) {
  const win = new EventTarget();
  const proto = {
    get activeElement() {
      return `${name} focus`;
    },
  };
  const doc = Object.setPrototypeOf(new EventTarget(), Object.setPrototypeOf(proto, EventTarget.prototype));
  const body = {
    children: [],
    appendChild(node) {
      this.children.push(node);
      return node;
    },
    append(...nodes) {
      this.children.push(...nodes);
    },
  };
  const found = new Map();
  Object.assign(doc, {
    body,
    found,
    getElementById: (id) => found.get(id) || null,
    querySelector: (selector) => found.get(selector) || null,
    querySelectorAll: (selector) => (found.has(selector) ? [found.get(selector)] : []),
    contains: (node) => body.children.includes(node),
  });
  const asked = [];
  Object.assign(win, {
    name,
    document: doc,
    closed: false,
    asked,
    confirm: (message) => {
      asked.push(message);
      return true;
    },
    alert: (message) => {
      asked.push(message);
    },
  });
  return win;
}

const element = (className) => ({ className, classList: { contains: (name) => className.split(' ').includes(name) } });
const fire = (target, type) => target.dispatchEvent(new Event(type));

function setup() {
  const main = fakeWindow('main');
  const revealed = [];
  main.api = { revealMainFromSidebar: (focus) => revealed.push(focus) };
  const bridge = createSidebarBridge(main);
  const other = fakeWindow('other');
  return { main, other, bridge, revealed };
}

test("the page's document and window are left as they are", () => {
  const { main, other, bridge } = setup();
  const before = {
    add: main.addEventListener,
    docAdd: main.document.addEventListener,
    byId: main.document.getElementById,
    one: main.document.querySelector,
    all: main.document.querySelectorAll,
    append: main.document.body.appendChild,
    confirm: main.confirm,
    alert: main.alert,
  };
  bridge.attach(other);
  const heard = [];
  main.document.addEventListener('mousedown', () => heard.push('main listener'));
  fire(other.document, 'mousedown');
  other.document.found.set('sidebar', 'the sidebar');
  assert.deepEqual(heard, [], 'a listener of this page does not hear the other window');
  assert.equal(main.document.getElementById('sidebar'), null, 'a lookup of this page does not look in the other window');
  fire(other, 'pointerdown');
  const menu = element('ctx-menu');
  main.document.body.appendChild(menu);
  main.confirm('here?');
  assert.deepEqual(main.document.body.children, [menu]);
  assert.deepEqual(main.asked, ['here?']);
  assert.deepEqual(other.asked, []);
  assert.deepEqual(
    {
      add: main.addEventListener,
      docAdd: main.document.addEventListener,
      byId: main.document.getElementById,
      one: main.document.querySelector,
      all: main.document.querySelectorAll,
      append: main.document.body.appendChild,
      confirm: main.confirm,
      alert: main.alert,
    },
    before,
  );
});

test('the window in use: the last press, key or context menu, in either window', () => {
  const { main, other, bridge } = setup();
  assert.equal(bridge.window(), null);
  assert.equal(bridge.activeWindow(), null);
  bridge.attach(other);
  assert.equal(bridge.window(), other);
  assert.equal(bridge.activeWindow(), null, 'nothing pressed there yet');
  for (const type of ['pointerdown', 'keydown', 'contextmenu']) {
    fire(other, type);
    assert.equal(bridge.activeWindow(), other, type);
    assert.equal(bridge.justUsed(), true);
    fire(main, type);
    assert.equal(bridge.activeWindow(), null, type);
    assert.equal(bridge.justUsed(), false);
  }
  fire(other, 'mousedown');
  assert.equal(bridge.activeWindow(), null, 'only pointerdown, keydown and contextmenu count');
  fire(other, 'keydown');
  other.closed = true;
  assert.equal(bridge.window(), null, 'a closed window is no window');
  other.closed = false;
  bridge.detach();
  assert.equal(bridge.activeWindow(), null, 'after the redock the main window again');
  fire(other, 'keydown');
  assert.equal(bridge.activeWindow(), null, 'the other window is no longer heard');
});

test("justUsed is a press in the sidebar's window within the last moments", () => {
  const { other, bridge } = setup();
  const realNow = Date.now;
  let now = 1000;
  Date.now = () => now;
  try {
    bridge.attach(other);
    fire(other, 'pointerdown');
    now += 1499;
    assert.equal(bridge.justUsed(), true);
    now += 1;
    assert.equal(bridge.justUsed(), false);
    assert.equal(bridge.justUsed(5000), true);
  } finally {
    Date.now = realNow;
  }
});

test('attach and detach are heard; bringTo moves a node to the window of what it points at', () => {
  const { main, other, bridge } = setup();
  const seen = [];
  const stop = bridge.subscribe(() => seen.push(bridge.window() ? 'attached' : 'detached'));
  bridge.attach(other);
  bridge.detach();
  bridge.detach();
  stop();
  bridge.attach(other);
  assert.deepEqual(seen, ['attached', 'detached']);
  const tip = { ownerDocument: main.document };
  bridge.bringTo(tip, { ownerDocument: other.document });
  assert.deepEqual(other.document.body.children, [tip]);
  bridge.bringTo(tip, null);
  assert.deepEqual(other.document.body.children, [tip]);
});
