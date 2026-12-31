// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// @ts-check
'use strict';
// What the test pages share: the typed loader and the sessions' ids.

const golden = require('../index');

/**
 * golden.loadLegacy for a page that knows its own window: the harness types the window of any page.
 * @template W
 * @overload
 * @param {import('./types').PageOptions<W>} options
 * @returns {Promise<import('./types').PageEnv<W>>}
 */
/** @param {import('../types').LegacyOptions} options */
function loadPage(options) {
  return golden.loadLegacy(options);
}

/**
 * `S1-…` to `S<count>-…`. Their positions are typed, as a page's lookups are: the scenarios read the ones their
 * page made.
 * @overload
 * @param {number} count
 * @returns {import('./types').PageIds}
 */
/** @param {number} count @returns {string[]} */
function sessionIds(count) {
  return Array.from({ length: count }, (/** @type {unknown} */ _, i) => `S${i + 1}-0000-aaaa-bbbb`);
}

/** A menu row as the Overview's page logs it: a separator, a heading, or a label with the size of its submenu. @param {import('./types').MenuItem} item */
function overviewRow(item) {
  if (item.sep) return '-';
  if (item.head) return `# ${item.head}`;
  return item.label + (item.submenu ? ` > ${item.submenu.length}` : '');
}

/** A menu row as the panel's page logs it: with its icon, and the rows of its submenu. @param {import('./types').MenuItem} item @returns {string} */
function panelRow(item) {
  if (item.sep) return '-';
  if (item.head) return `# ${item.head}`;
  const icon = item.icon ? ` [${item.icon.match(/data-picon="(\w+)"/)?.[1] || 'icon'}]` : '';
  const submenu = item.submenu ? ` > ${item.submenu.map(panelRow).join(', ')}` : '';
  return item.label + icon + submenu;
}

module.exports = { loadPage, sessionIds, overviewRow, panelRow };
