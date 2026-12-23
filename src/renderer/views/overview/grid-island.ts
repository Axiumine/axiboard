// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Overview's ties to the rest of the page (grid-deps.ts), made once when the page starts. Only islands/index.tsx
// imports this module, so what it imports closes no cycle.
import { runAction } from './actions';
import { gridDeps } from './grid-deps';

export function installOverviewGrid(): void {
  gridDeps.runAction = runAction;
}
