// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Git Graph dialogs (legacy git-graph-dialogs.js) are the module dialogs.ts, imported by their callers: nothing
// is left to do when the page loads. (The names that script declared, which the tests still drive the page by, are
// testing/page-names/views/git-graph/dialogs/island.ts.)

/** The entry of the page keeps the call where git-graph-dialogs.js was. */
export function installGitGraphDialogs(): void {}
