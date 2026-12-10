// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// R21b (b): the task popover and the React dialogs converted to overlay-target.ts
// and owner-document.tsx, with the sidebar detached, under the bridge as it is
// (two-windows.ts, patches and all). The cases: overlays-detached-b.scenarios.tsx;
// overlays-detached-b-unpatched.test.tsx runs them without the patches.
// Run: npx vitest run src/renderer/views/sidebar/overlays-detached-b
import { createSidebarBridge } from './two-windows';
import { overlayBCases } from './overlays-detached-b.scenarios';

overlayBCases(createSidebarBridge);
