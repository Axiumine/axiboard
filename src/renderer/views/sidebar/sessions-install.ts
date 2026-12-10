// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Sessions tab's list (legacy sidebar.js, session-list.js and search-results.js): its modules are imported by
// their callers, and nothing is left to do when the page loads. (The page globals those scripts declared, which the
// tests still drive the page by, are testing/page-names/views/sidebar/sessions-install.ts.)

/** Nothing to subscribe: the entry of the page keeps the call where the list's scripts were. */
export function installSidebarSessions(): void {}
