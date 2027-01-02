// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The project page shell (projects-view.js from "Main area: which project view to show" to the
// end, and project-window.js; after their conversion, the TypeScript modules under
// views/project-page/) against its goldens: routing between the project's views, working mode,
// folder git, the Overview page and its tab bar, the project window, track cards, Plan and Todos,
// Settings and the Move popover. The goldens were written from the legacy
// scripts (phase A); once they are gone the TypeScript page must give the same HTML, window.api
// calls, stand-in calls, dialogs and saved choices. R20B_CONVERTED=1 runs the converted island
// beside the legacy file for what it publishes (see testing/golden/r20b/project-page.js).
// Scenarios: testing/golden/r20b/scenarios.js. One process runs out of memory on all of them, and on half of them: this
// file runs every fourth one, and project-page-golden-2, -3 and -4.test.js the rest.
require('../testing/golden/r20b/run-part')(0);
