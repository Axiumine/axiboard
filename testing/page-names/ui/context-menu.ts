// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The page global of ui/context-menu.ts: `openCtxMenu`, a read-only page global (the legacy `let` that
// project-git-graph-view.js and session-overview.js test with `typeof openCtxMenu !== 'undefined' && openCtxMenu`), for the
// tests that drive a page by it (testing/page-names/README.md).
import { openContextMenu } from '../../../src/renderer/ui/context-menu';

export function installOpenCtxMenuGlobal(target: object = window): void {
  Object.defineProperty(target, 'openCtxMenu', { configurable: true, enumerable: true, get: () => openContextMenu() });
}
