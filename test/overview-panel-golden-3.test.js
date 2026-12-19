// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Session Overview's panel against its goldens, share 3 of 4: the search and
// its results bar, the sessions, filter, sort, group and layout controls, the
// + New session menu, the same panel in a project's "Filter & view" popover, what
// it asks of window.api and of the Overview. The goldens were written from the
// legacy session-overview-panel.js (phase A); the TypeScript panel
// (views/overview/panel.ts) must give the same HTML, window.api calls, page calls
// and saved choices. Scenarios: testing/golden/r18a/panel-scenarios.js; why four
// files: testing/golden/r18a/panel-suite.js.
const { definePanelSuite } = require('../testing/golden/r18a/panel-suite');

definePanelSuite(3);
