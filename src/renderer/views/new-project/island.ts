// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The New project dialog (legacy projects-view.js: showNewProjectDialog and slugifyClient) is NewProjectDialog.tsx,
// imported by its callers; nothing is left to do when the page loads. (Its names, which the tests still drive a page
// by, are testing/page-names/views/new-project/island.ts.)

/** The entry of the page keeps the call where projects-view.js's dialog was. */
export function installNewProjectDialog(): void {}
