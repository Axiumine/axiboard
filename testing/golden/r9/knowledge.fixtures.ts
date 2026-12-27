// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Node Knowledge tab as a whole (legacy project-knowledge-view.js, -explore.js,
// -analysis.js, -lens.js, -agents.js and -links.js over the shared
// knowledge-model.js): scenarios that drive the tab the way the project page
// does, through the globals the tab publishes (renderKnowledgeTab, knOpenImpact,
// knOpenFileSymbols, knGitMenuItems, knImpactButtonHtml, knIsAttached,
// knInstallAgents) and through DOM interactions. The legacy
// capture (knowledge.capture.test.ts) and the React side run the same scenarios on
// the same page (knowledge.page.ts) and record the same things: the view's
// normalized HTML, the window.api calls, the dialogs, menus and page actions the tab
// triggered (stand-ins recorded by name), the Lens host outside the page body.
// Made-up demo data only.

import type { Scenario } from './knowledge-steps';
import { GATE_SCENARIOS } from './knowledge-gate.fixtures';
import { SEARCH_SCENARIOS } from './knowledge-search.fixtures';
import { QUERY_SCENARIOS } from './knowledge-query.fixtures';
import { SETTINGS_SCENARIOS } from './knowledge-settings.fixtures';
import { EVENT_SCENARIOS } from './knowledge-events.fixtures';
export { NOW, fullStatus, projectOf, ROOT, APP } from './knowledge-status';
export type { ProjectVariant } from './knowledge-status';
export { CYCLES, ARCHITECTURE, SCHEMA, SEARCH_PAGE_2, SEARCH_PAGE_1, CODE_PAGE_2, CODE_PAGE_1, SNIPPET, OUTLINE, TRACE_RUN, TRACE, IMPACT_TESTS, IMPACT_PAGE_2, IMPACT_PAGE_1, QUERY_PAGE_2, QUERY_PAGE_1, GAPS, COVERAGE_CHECK, ADR_OUTLINE, ADR_TEXT, LENS, MODULES, COMPARE } from './knowledge-answers';

export type { Driver, Rect } from './knowledge-driver';

export const SCENARIOS: Record<string, Scenario> = {
  ...GATE_SCENARIOS,
  ...SEARCH_SCENARIOS,
  ...QUERY_SCENARIOS,
  ...SETTINGS_SCENARIOS,
  ...EVENT_SCENARIOS,
};

export const SCENARIO_NAMES = Object.keys(SCENARIOS);
