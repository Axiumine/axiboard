// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
const srcPaths = require('../testing/paths');
const { legacyScript } = require('../testing/renderer-classic');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

// The Session Overview's hand tool (views/overview/pan.ts since R18b; session-overview-pan.js was its classic script): a shield
// that takes the mouse while it is on, and a drag that scrolls the sessions and,
// past the edge, moves the cards area.

const read = (name) => fs.readFileSync(srcPaths.file(`public/${name}`), 'utf8');

function element() {
  const classes = new Set();
  const el = {
    className: '',
    title: '',
    innerHTML: '',
    dataset: {},
    attributes: {},
    listeners: {},
    children: [],
    parentNode: null,
    clientWidth: 1000,
    clientHeight: 600,
    style: {
      values: {},
      setProperty(name, value) {
        this.values[name] = value;
      },
    },
    classList: {
      add: (name) => classes.add(name),
      remove: (name) => classes.delete(name),
      contains: (name) => classes.has(name),
      toggle: (name, on) => {
        if (on) classes.add(name);
        else classes.delete(name);
      },
    },
    setAttribute(name, value) {
      el.attributes[name] = value;
    },
    addEventListener(type, fn) {
      el.listeners[type] ||= [];
      el.listeners[type].push(fn);
    },
    dispatch(type, event = {}) {
      for (const fn of el.listeners[type] || []) fn({ preventDefault() {}, ...event });
    },
    appendChild(child) {
      el.children.push(child);
      child.parentNode = el;
      return child;
    },
    remove() {
      el.parentNode.children = el.parentNode.children.filter((c) => c !== el);
      el.parentNode = null;
    },
    setPointerCapture() {},
    contains: (other) => other === el,
    closest: () => null,
  };
  return el;
}

/** An element that scrolls from 0 to `maxX` across and 0 to `maxY` down, as the browser clamps it. */
function scroller(maxX, maxY) {
  let left = 0;
  let top = 0;
  // defineProperties, not Object.assign, which would copy the values and lose the clamp.
  return Object.defineProperties(element(), {
    scrollLeft: {
      get: () => left,
      set: (value) => {
        left = Math.min(maxX, Math.max(0, value));
      },
    },
    scrollTop: {
      get: () => top,
      set: (value) => {
        top = Math.min(maxY, Math.max(0, value));
      },
    },
  });
}

// Since R18b the hand's button is a React root (PanParts.tsx), which a hand-made element cannot host: the button is
// a jsdom one, given what the tests read off the old fake (`attributes[name]`, `dispatch(type)`, its place in the fake header).
const { JSDOM } = require('jsdom');
const buttonDocument = new JSDOM('<!doctype html><html><body></body></html>').window.document;
function hostButton() {
  const el = buttonDocument.createElement('button');
  const attributes = new Proxy({}, { get: (_target, name) => el.getAttribute(String(name)) });
  Object.defineProperty(el, 'attributes', { value: attributes });
  // The fake header it is appended to (element().appendChild sets parentNode, element().remove takes it off).
  Object.defineProperty(el, 'parentNode', { value: null, writable: true });
  el.remove = () => {
    el.parentNode.children = el.parentNode.children.filter((c) => c !== el);
    el.parentNode = null;
  };
  el.dispatch = (type, event = {}) => {
    el.dispatchEvent(Object.assign(new buttonDocument.defaultView.Event(type), event));
  };
  return el;
}

function harness({ maxX = 0, maxY = 0, carousel = null } = {}) {
  const header = element();
  const body = element();
  const cardsEl = scroller(maxX, maxY);
  const root = Object.assign(element(), {
    querySelector: (selector) => (selector === '.ov-header' ? header : body),
  });
  const context = vm.createContext({
    ovState: { root, cardsEl, maximized: null },
    setTimeout,
    clearTimeout,
    queueMicrotask,
    console,
    window: buttonDocument.defaultView,
    navigator: buttonDocument.defaultView.navigator,
    document: {
      createElement: (tag) => (tag === 'button' ? hostButton() : element()),
      elementsFromPoint: () => (carousel ? [{ closest: () => carousel }] : []),
    },
  });
  vm.runInContext(legacyScript('session-overview-pan.js'), context); // the script that stands for the deleted classic script
  context.mountOverviewPan(root);
  const button = header.children[0];
  const shield = () => body.children[0];
  const drag = (dx, dy) => {
    shield().dispatch('pointerdown', { button: 0, pointerId: 1, clientX: 500, clientY: 300 });
    shield().dispatch('pointermove', { pointerId: 1, clientX: 500 + dx, clientY: 300 + dy });
    shield().dispatch('pointerup', { pointerId: 1 });
  };
  const offsets = () => [cardsEl.style.values['--ov-pan-x'], cardsEl.style.values['--ov-pan-y']];
  return { context, root, body, cardsEl, button, shield, drag, offsets };
}

test('the button puts a shield over the body, and takes it off', () => {
  const { button, body, shield } = harness();
  assert.equal(body.children.length, 0);
  assert.equal(button.attributes['aria-pressed'], 'false');
  button.dispatch('click');
  assert.equal(shield().className, 'ov-pan-shield');
  assert.equal(button.attributes['aria-pressed'], 'true');
  assert.equal(button.classList.contains('active'), true);
  button.dispatch('click');
  assert.equal(body.children.length, 0);
  assert.equal(button.attributes['aria-pressed'], 'false');
});

test('a drag scrolls first, and moves the area with what is left', () => {
  const { button, cardsEl, drag, offsets } = harness({ maxX: 100, maxY: 100 });
  button.dispatch('click');
  // Up and left: the sessions follow the hand, so the page scrolls on.
  drag(-130, -40);
  assert.equal(cardsEl.scrollLeft, 100);
  assert.equal(cardsEl.scrollTop, 40);
  assert.deepEqual(offsets(), ['-30px', '0px']);
  assert.equal('panned' in cardsEl.dataset, true);
  // Back: the area comes home before the page scrolls.
  drag(50, 10);
  assert.equal(cardsEl.scrollLeft, 80);
  assert.equal(cardsEl.scrollTop, 30);
  assert.deepEqual(offsets(), ['0px', '0px']);
  assert.equal('panned' in cardsEl.dataset, false);
});

test('a page that does not scroll moves every way, and stays partly in view', () => {
  const { button, drag, offsets } = harness();
  button.dispatch('click');
  drag(200, -100);
  assert.deepEqual(offsets(), ['200px', '-100px']);
  drag(5000, -5000);
  assert.deepEqual(offsets(), ['920px', '-520px']);
});

test('the carousel under the pointer scrolls before the page', () => {
  const carousel = scroller(50, 0);
  const { button, cardsEl, drag, offsets } = harness({ maxX: 30, carousel });
  button.dispatch('click');
  drag(-90, 0);
  assert.equal(carousel.scrollLeft, 50);
  assert.equal(cardsEl.scrollLeft, 30);
  assert.deepEqual(offsets(), ['-10px', '0px']);
});

test('the wheel scrolls and never moves the area; Shift scrolls across', () => {
  const { button, cardsEl, shield, offsets } = harness({ maxX: 100, maxY: 100 });
  button.dispatch('click');
  shield().dispatch('wheel', { deltaX: 0, deltaY: 500, shiftKey: false });
  assert.equal(cardsEl.scrollTop, 100);
  shield().dispatch('wheel', { deltaX: 0, deltaY: 60, shiftKey: true });
  assert.equal(cardsEl.scrollLeft, 60);
  assert.deepEqual(offsets(), [undefined, undefined]);
});

test('the right button does not drag, and a maximized card stays put', () => {
  const { context, button, cardsEl, shield, drag, offsets } = harness({ maxX: 100 });
  button.dispatch('click');
  shield().dispatch('pointerdown', { button: 2, pointerId: 1, clientX: 0, clientY: 0 });
  shield().dispatch('pointermove', { pointerId: 1, clientX: -50, clientY: 0 });
  assert.equal(cardsEl.scrollLeft, 0);
  context.ovState.maximized = {};
  drag(-50, -50);
  assert.equal(cardsEl.scrollLeft, 0);
  assert.deepEqual(offsets(), [undefined, undefined]);
});

test('a double click puts the area back; turning the tool off leaves it there', () => {
  const { button, shield, drag, offsets } = harness();
  button.dispatch('click');
  drag(40, 40);
  button.dispatch('click');
  assert.deepEqual(offsets(), ['40px', '40px']);
  button.dispatch('click');
  shield().dispatch('dblclick');
  assert.deepEqual(offsets(), ['0px', '0px']);
});

test('closing the page takes the tool away and puts the area back', () => {
  const { context, root, button, body, drag, offsets } = harness();
  button.dispatch('click');
  drag(40, 40);
  context.unmountOverviewPan();
  assert.equal(body.children.length, 0);
  assert.equal(root.querySelector('.ov-header').children.length, 0);
  assert.deepEqual(offsets(), ['0px', '0px']);
});

test('the page loads the hand tool after the overview, which reaches it through guards', () => {
  // R24: the page's module entry as the classic tag of its bundle, its vendor tags where they were (testing/classic/pages.js).
  const scripts = [
    ...require('../testing/classic/pages')
      .withVendorTags(read('index.html'), 'index')
      .matchAll(/<script src="([^"]+)"><\/script>/g),
  ].map((match) => match[1]);
  // The overview is TypeScript now (R18a), installed by the islands bundle, which loads before every classic script.
  // The hand tool too (R18b): no tag of its own; the overview page imports it (R23g: no module publishes page globals).
  assert.ok(scripts.includes('islands-index.js'));
  assert.ok(!scripts.includes('session-overview-pan.js'));
  assert.match(fs.readFileSync(srcPaths.file('src/renderer/views/overview/overview-outer.ts'), 'utf8'), /from '\.\/pan';/);
  assert.ok(!scripts.includes('session-overview.js'));
  // The page's scope is a module of its own (overview-scope.ts): the hand tool is reset from there.
  const overview = read('session-overview.js') + fs.readFileSync(srcPaths.file('src/renderer/views/overview/overview-scope.ts'), 'utf8');
  assert.match(overview, /!inProject\) outer\.mountOverviewPan\(root\)/);
  assert.match(overview, /^ {2}outer\.unmountOverviewPan\(\);/m);
  assert.equal(overview.match(/\bresetOverviewPan\(\);/g).length, 2);
});
