// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Git Graph's *Html builders, for the tests only (D2b). The tab draws its
// parts as live React roots now (views/git-graph/root.tsx); these give the
// markup of the same components, under the names the legacy builders had,
// so the tests that read the HTML of one part keep their assertions.
export * from './view-markup';
export * from './details-markup';
export * from './settings-markup';
export * from './compare-markup';
