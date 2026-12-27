// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// @ts-check
'use strict';
// What the modules of window-scenarios.js share: the SCENARIOS they add to, how one is declared, and what a step reads of a document.

const { runScenario } = require('./window-page');

/** @type {Record<string, (golden: typeof import('../index')) => Promise<object>>} */
const SCENARIOS = {};

const scenario = (/** @type {string} */ name, /** @type {import('./window-page').WindowPageOptions} */ opts, /** @type {(page: import('./types').WindowPage, add: import('./types').AddStep) => Promise<void>} */ body) => {
  SCENARIOS[name] = (golden) => runScenario(golden, opts, body);
};

/** The styles in the head of a document, in order (kind and what tells them apart). @param {Document} doc */
const heads = (doc) => [...doc.head.children].map((c) => `${c.localName}${c.getAttribute('href') ? ' ' + c.getAttribute('href') : ''}${c.localName === 'style' ? ' ' + c.textContent : ''}`);

/** The attributes of the <html> of a document, sorted. @param {Document} doc */
const rootAttrs = (doc) => [...doc.documentElement.attributes].map((a) => `${a.name}=${a.value}`).sort();
/** The classes of the body of a document, sorted. @param {Document} doc */
const bodyClasses = (doc) => [...doc.body.classList].sort();

module.exports = { SCENARIOS, scenario, heads, rootAttrs, bodyClasses };
