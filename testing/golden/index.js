// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The golden harness: prove that a React component gives the same output
// (normalized HTML and window.api calls) as the legacy DOM view for the same
// inputs. See README.md.
'use strict';

const { loadLegacy, legacyPageHtml, scriptTags, DEFAULT_DENY } = require('./load-legacy');
const { renderReact } = require('./render-react');
const { normalizeHtml, normalizeStyle } = require('./normalize');
const { expectGolden, matchGolden } = require('./goldens');
const { createFakeApi, cloneArg } = require('./fake-api');
const { createEnv, settle, FakeClock } = require('./env');
const { legacyRoot } = require('./paths');

/** Is jsdom (and React, for renderReact) installed? Tests skip with this message when not. */
function missingDeps(/** @type {string[]} */ names = ['jsdom', 'react', 'react-dom']) {
  const missing = names.filter((name) => {
    try {
      require.resolve(name);
      return false;
    } catch {
      return true;
    }
  });
  return missing.length ? `golden harness: ${missing.join(', ')} not installed (dev dependencies added by the port's L1)` : '';
}

module.exports = {
  loadLegacy,
  legacyPageHtml,
  renderReact,
  normalizeHtml,
  normalizeStyle,
  expectGolden,
  matchGolden,
  createFakeApi,
  cloneArg,
  createEnv,
  settle,
  FakeClock,
  legacyRoot,
  scriptTags,
  DEFAULT_DENY,
  missingDeps,
};
