// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// R21b: the ui/ menus and dialogs built outside React, the editor's menu and
// the page's questions, with the sidebar detached, under the bridge as it is
// (two-windows.ts, patches and all). The cases: overlays-detached-ui.scenarios.tsx;
// overlays-unpatched.test.tsx runs them without the patches.
// Run: npx vitest run src/renderer/views/sidebar/overlays-detached-ui
import { createSidebarBridge } from './two-windows';
import { overlayUiCases } from './overlays-detached-ui.scenarios';

overlayUiCases(createSidebarBridge);
