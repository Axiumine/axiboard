// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The RF2 UI primitives (the one menu style, the one-field prompt, the scrolling tab bars): their modules (ui/) are
// imported by their callers, so nothing is installed. (The old global names the legacy pages called them by, which the
// tests still drive a page by, are testing/page-names/ui/legacy-primitives.ts.) No React here.

/** The entry of the page keeps the call where projects-view.js's primitives were. */
export function installLegacyPrimitives(): void {}
