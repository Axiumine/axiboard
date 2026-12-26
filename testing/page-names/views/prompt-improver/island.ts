// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The page globals of views/prompt-improver/island.tsx (the improver's functions the shell, the terminal manager, grid,
// tiles and overview called by their page-global names), for the tests that drive a page by them
// (testing/page-names/README.md): published from what installPromptImproverIsland set up, so the production install runs first.
import { improverMain } from '../../../../src/renderer/views/prompt-improver/PromptImproverMain';
import { pageWindow } from '../../publish';

export function installPromptImproverIsland(target: Record<string, unknown> = pageWindow()): void {
  Object.assign(target, improverMain());
}
