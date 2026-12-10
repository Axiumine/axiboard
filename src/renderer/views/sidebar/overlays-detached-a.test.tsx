// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// R21b, files and git views: dialogs and listeners with the sidebar detached,
// under the bridge as it is (two-windows.ts, patches and all). The cases:
// overlays-detached-a.scenarios.tsx; overlays-unpatched-a.test.tsx runs them
// without the patches.
// Run: npx vitest run src/renderer/views/sidebar/overlays-detached-a
import { createSidebarBridge } from './two-windows';
import { overlayCasesA } from './overlays-detached-a.scenarios';

overlayCasesA(createSidebarBridge);
