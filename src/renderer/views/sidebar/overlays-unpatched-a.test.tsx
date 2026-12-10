// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// R21b, files and git views: the same cases as overlays-detached-a.test.tsx
// with a bridge that has none of two-windows.ts's patches, as the page will
// have once R21b part 2 deletes them.
// Run: npx vitest run src/renderer/views/sidebar/overlays-unpatched-a
import { unpatchedBridge } from './overlays-detached-ui.scenarios';
import { overlayCasesA } from './overlays-detached-a.scenarios';

overlayCasesA(unpatchedBridge);
