// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The main page's containers, rendered by React (app/shell/Containers.tsx, R22a), are the markup index.html held inside
// <body>: the same tree, node by node, whitespace text nodes included. testing/golden/r22a/index-body.html is that
// markup as it was, frozen. HTML comments are not rendered, so they are taken out of the reference first.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { JSDOM } = require('jsdom');
const { setInnerHtml } = require('../testing/test-dom.ts');

// A browser for react-dom/client: its globals exist before the module loads.
const dom = new JSDOM('<!doctype html><html><head></head><body></body></html>');
globalThis.window = dom.window;
globalThis.document = dom.window.document;
globalThis.IS_REACT_ACT_ENVIRONMENT = false;
const React = require('react');
const { flushSync } = require('react-dom');
const { createRoot } = require('react-dom/client');
const { AppContainers } = require('../src/renderer/app/shell/Containers.tsx');

const golden = fs.readFileSync(path.join(__dirname, '../testing/golden/r22a/index-body.html'), 'utf8');

/** The tree below `node` as plain data: tags, attributes (sorted), text. A style attribute is compared as its declarations. */
function tree(node) {
  if (node.nodeType === 3) return { text: node.data };
  assert.equal(node.nodeType, 1, `unexpected node type ${node.nodeType}`);
  const attributes = [...node.attributes].map((a) => [a.name, a.name === 'style' ? node.style.cssText : a.value]).sort(([a], [b]) => (a < b ? -1 : 1));
  return { tag: node.localName, namespace: node.namespaceURI, attributes, children: [...node.childNodes].map(tree) };
}

function withoutComments(root) {
  const walker = root.ownerDocument.createTreeWalker(root, 128 /* NodeFilter.SHOW_COMMENT */);
  const found = [];
  for (let n = walker.nextNode(); n; n = walker.nextNode()) found.push(n);
  for (const n of found) n.remove();
  return found.length;
}

test('AppContainers renders the markup index.html held in <body>, node by node', () => {
  const reference = setInnerHtml(document.createElement('div'), golden);
  const dropped = withoutComments(reference);
  assert.equal(dropped, 7, 'the markup holds seven comments');

  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = createRoot(container);
  flushSync(() => root.render(React.createElement(AppContainers)));

  const want = [...reference.childNodes].map(tree);
  const got = [...container.childNodes].map(tree);
  assert.equal(got.length, want.length, 'same number of top-level nodes');
  // One node at a time, so the failure names the first that differs.
  const same = (a, b, where) => {
    assert.deepEqual({ ...a, children: undefined }, { ...b, children: undefined }, where);
    assert.equal((a.children || []).length, (b.children || []).length, `${where}: children`);
    (a.children || []).forEach((child, i) => same(child, b.children[i], `${where} > ${child.tag || '#text'}[${i}]${child.attributes ? '#' + (child.attributes.find(([n]) => n === 'id') || [])[1] : ''}`));
  };
  got.forEach((node, i) => same(node, want[i], `body > ${node.tag || '#text'}[${i}]`));
  assert.deepEqual(got, want);

  // The ids the page's scripts look up are all there, once each.
  const ids = [...container.querySelectorAll('[id]')].map((e) => e.id);
  assert.equal(new Set(ids).size, ids.length, 'no id twice');
  assert.ok(ids.length > 100, `${ids.length} ids`);
  root.unmount();
});
