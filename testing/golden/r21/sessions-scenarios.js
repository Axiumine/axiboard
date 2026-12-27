// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// @ts-check
'use strict';
// The Sessions tab's list (legacy sidebar.js with session-list.js and search-results.js; later the
// TypeScript/React twin under views/sidebar/): the folders, the flat list, worktrees, slug groups,
// the "+ N older" toggles, searches, the session states, the stars, the order kept or resorted,
// every handler of a row and a header, and the state a re-render carries (collapsed headers, an open
// "older" list, a row with an open rename input). Driven through the page's globals and DOM events
// (sessions-page.js), so the same scenarios run before and after the conversion
// (test/sidebar-sessions-golden.test.js). Goldens: testing/golden/r21/__goldens__/sessions-*.json.
//
// Every scenario returns { steps, errors }: a step is { step, html (#sidebar-content, normalized),
// calls (window.api since the step before), log (what the stand-ins were called with), dialogs,
// storage (sessionStorage changes), sortedOrder, searchShown, activeSessionId, focus }. Nothing in
// them is an internal object of the file under test: the DOM, the calls and the log only.
const { SCENARIOS } = require('./sessions-scenarios-base');
const { legacyMode, GOLDENS } = require('./sessions-page');

// Each module adds its scenarios to SCENARIOS, in this order.
require('./sessions-scenarios-layout');
require('./sessions-scenarios-rows');
require('./sessions-scenarios-renders');

module.exports = { SCENARIOS, GOLDENS, legacyMode, legacyProjectPage: legacyMode };
