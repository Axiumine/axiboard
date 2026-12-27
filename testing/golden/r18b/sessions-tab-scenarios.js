// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// @ts-check
'use strict';
// A project's Sessions tab (sessions-tab.js; later views/sessions-tab): Chat, Terminal or
// Cards per project, the bar under the tabs (#sessions-bar: the switch, Add to
// split, Sort / direction / "Filter & view" with its badge / Re-sort, the
// buttons of the session in focus moved in from #terminal-header, "Stop N
// running"), the Filter & view popover (the Overview's panel, closed by an outside
// press or Esc), and dragging a session into the split (dragstart, dragover with
// the drop hint, drop). Driven through the page's globals and DOM events
// (sessions-tab-page.js, which is r18a's Overview page with the tab on top), so
// the same scenarios run before and after the conversion
// (test/sessions-tab-golden.test.js).
// Goldens: testing/golden/r18b/__goldens__/sessions-tab-*.json.
//
// What a module has to keep (found by reading the legacy file):
// 1. ORDER AT LOAD. sessions-tab.js comes after the Overview family and
//    projects-view.js in index.html. At DOMContentLoaded (once; only when
//    window.api exists and neither PROJECT_WINDOW nor SESSION_WINDOW is set) it
//    builds the bar (buildSessionsBar: `#sessions-bar` inserted as the FIRST child
//    of #terminal-area, from the SESSIONS_BAR_HTML markup below) and registers on
//    `document`: mousedown + mouseup (capture), dragstart, dragenter / dragleave
//    (capture), dragleave, dragover (capture), drop (capture), dragend (capture),
//    in this order. Its bar-building reads SessionViewModel.sortChoices(true).
// 2. THE BAR'S MARKUP (attribute for attribute; the sort select's options come
//    from SessionViewModel): .ax-seg (role group, aria-label "Show the sessions
//    as") with two buttons [data-mode] Chat, Terminal and Cards, .ax-tools.ax-split-tools
//    with button.ax-btn.ax-add "+ Add to split", .ax-tools.ax-cards-tools with
//    select.session-filter-select.ax-sort, button.ax-icon-btn.ax-dir (aria-pressed),
//    button.ax-btn.ax-view (aria-haspopup dialog, aria-expanded) holding
//    span.ax-badge[hidden], button.ax-btn.ax-resort, then span.ax-spacer,
//    div.ax-session-tools (aria-label "The session in focus") and
//    button.ax-btn.ax-stop[hidden]. refreshSessionsBar sets: the class `ax-cards`
//    on the bar, `active` and aria-pressed on the switch's buttons, `disabled` on
//    .ax-add, the select's value (not while it has the focus), `active` and
//    aria-pressed on .ax-dir, the badge's text and `hidden`, and the stop button's
//    `hidden` and text ("Stop N running").
// 3. THE BUTTONS OF THE SESSION IN FOCUS. command-catalog-btn then
//    prompt-improver-btn are moved (not copied) into .ax-session-tools while the
//    bar shows a project (refreshSessionsBar), and put back into
//    #terminal-header-controls by syncSessionsBar when no project's page is around
//    its sessions: before the next of the two that is in the header, else before
//    #project-files-btn, else before #terminal-stop-btn, else last.
// 4. THE POPOVER: `div.ax-view-popover[role=dialog][aria-label="Filter and view"]`
//    appended to <body> holding `div.ovp-in-bar`, positioned with style top / left
//    / max-height from the anchor's rect and the window; the anchor gets
//    aria-expanded and `active`; the panel is drawn in it by showOverviewPanelIn
//    and given back by hideOverviewPanelIn. The outside-press and Esc listeners are
//    registered one timer tick later (setTimeout 0) and only if it is still open.
// 5. THE DROP HINT: `div#session-drop-hint` made on first use, appended to <body>,
//    shown with style left / top / width / height.
// 6. Page functions other scripts call by bare name: sessionsTabMode,
//    projectHasOpenSessions, showProjectCards, showProjectTerminal, leaveProjectCards,
//    syncSessionsBar, refreshSessionsBar, startSessionDrag, projectOpenSessions,
//    addToSplitCandidates, canDropSession, sessionsTabUnavailable.
const { SCENARIOS, legacySessionsTab } = require('./sessions-tab-scenarios-base');
const { GOLDENS } = require('./common');

// Each module adds its scenarios to SCENARIOS, in this order.
require('./sessions-tab-scenarios-bar');
require('./sessions-tab-scenarios-controls');
require('./sessions-tab-scenarios-drag');

module.exports = { SCENARIOS, GOLDENS, legacySessionsTab };
