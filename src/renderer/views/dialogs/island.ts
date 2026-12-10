// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The session dialogs and launch helpers (legacy dialogs.js) and the settings form (legacy session-config-form.js):
// the modules of this folder and of ../session-config-form, imported by their callers. Nothing is left to do when the
// page loads. (The global names those scripts declared, which the tests still drive the page by, are
// testing/page-names/views/dialogs/island.ts.)

/** The entry of the page keeps the call where dialogs.js and session-config-form.js were. */
export function installDialogs(): void {}
