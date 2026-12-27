// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The search panel of the Session Overview against a fake page, for test/session-overview-panel*.test.js.
const srcPaths = require('../../testing/paths');
const { legacyScript } = require('../../testing/renderer-classic');
const fs = require('node:fs');

// The Sessions tab as the Session Overview's control panel
// (views/overview/panel.ts): its search, the summary of the results bar, and
// the hooks in the files shared with upstream that make the tab open the page
// instead of listing sessions.

const read = (name) => fs.readFileSync(srcPaths.file(`public/${name}`), 'utf8');

// The panel is TypeScript now (R18a, views/overview/panel.ts and OverviewPanel.tsx): vm runs use the script that
// stands for it (installOverviewPanel, window = the context), the assertions about its text read the modules.
const panelSource = legacyScript('session-overview-panel.js');
const panelText = read('session-overview-panel.js') + fs.readFileSync(srcPaths.file('src/renderer/views/overview/OverviewPanel.tsx'), 'utf8');
const searchResults = legacyScript('search-results.js');

// The panel reads the model's lists (OVERVIEW_*) when it runs, as in the app.
const model = [read('session-view-model.js'), legacyScript('session-list.js'), legacyScript('session-overview-model.js')].join('\n');

module.exports = { read, panelSource, panelText, searchResults, model };
