// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// @ts-check
'use strict';
// The ids the Overview's pages give their sessions.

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

module.exports = { sessionIds };
