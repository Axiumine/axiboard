// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A real element for the node tests of the Git Graph that read what the tab
// drew (D2b): the tab draws its parts as live React roots, which need a DOM
// element (a stand-in object is left as it is). The element is in a jsdom
// document's body, so it is connected as the Git view's body is.
/** @type {typeof import('jsdom')} */
const { JSDOM } = require('jsdom');

/** @type {import('jsdom').JSDOM | null} */
let dom = null;

function page() {
  if (!dom) dom = new JSDOM('<!doctype html><html><body></body></html>');
  return dom.window.document;
}

/**
 * A connected <div> of a jsdom document. React reads a global `window` while
 * it draws, and the icons are parsed with the global `document`: each is set
 * (window to an empty object, document to the jsdom one) when the test has none.
 */
function realBody() {
  const doc = page();
  const el = doc.createElement('div');
  doc.body.appendChild(el);
  if (typeof global.window === 'undefined') Object.assign(global, { window: {} });
  if (typeof global.document === 'undefined') Object.assign(global, { document: doc });
  return el;
}

/** The jsdom document realBody's elements belong to (for a test that needs `document` itself). */
function realDocument() {
  return page();
}

module.exports = { realBody, realDocument };
