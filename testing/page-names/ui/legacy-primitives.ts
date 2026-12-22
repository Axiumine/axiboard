// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The page globals of ui/legacy-primitives.ts (the RF2 UI primitives the legacy pages called by their old global names:
// showContextMenu and its helpers, the openCtxMenu global, showPromptDialog, bindScrollingTabs), for the tests that drive a
// page by them (testing/page-names/README.md).
import { closeContextMenu, placeMenu, showContextMenu } from '../../../src/renderer/ui/context-menu';
import { bindScrollingTabs } from '../../../src/renderer/ui/scrolling-tabs';
import { showPromptDialog } from '../../../src/renderer/ui/prompt-dialog';
import { installOpenCtxMenuGlobal } from './context-menu';
import { pageWindow } from '../publish';

export function installLegacyPrimitives(target: Record<string, unknown> = pageWindow()): void {
  // The one menu style (showContextMenu and its helpers, the openCtxMenu global).
  target.showContextMenu = showContextMenu;
  target.closeContextMenu = closeContextMenu;
  target.placeMenu = placeMenu;
  installOpenCtxMenuGlobal(target);
  // The one-field prompt and the scrolling tab bars.
  target.showPromptDialog = showPromptDialog;
  target.bindScrollingTabs = bindScrollingTabs;
}
