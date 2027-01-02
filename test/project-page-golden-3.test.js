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
// Scenarios: testing/golden/r20b/scenarios.js. This is the third of them that test/project-page-golden-3.test.js runs.
const { projectPageTests } = require('../testing/golden/r20b/part');

projectPageTests(2);
