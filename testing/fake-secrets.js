// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A secret box that "seals" with reversible text (`enc(text)`), for the tests of what uses one: a test can see what was stored,
// make a read fail, or ask for a value to be sealed again.
'use strict';

/** @param {{ reseal?: boolean, failOpen?: Error | null, failSeal?: Error | null }} [options] */
function fakeSecrets({ reseal = false, failOpen = null, failSeal = null } = {}) {
  /** @type {string[]} */
  const opened = [];
  const box = {
    mode: 'system',
    available: async () => true,
    seal: async (/** @type {string} */ plain) => {
      if (failSeal) throw failSeal;
      return `enc(${plain})`;
    },
    open: async (/** @type {string} */ stored) => {
      opened.push(stored);
      if (failOpen) throw failOpen;
      return { plain: stored.replace(/^(?:enc|old)\((.*)\)$/, '$1'), reseal };
    },
  };
  return { box, secrets: () => box, opened };
}

module.exports = { fakeSecrets };
