// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// R21b: the same cases as overlays-detached-ui.test.tsx with a bridge that has
// none of two-windows.ts's patches (no patched lookups, listeners, body
// appends or questions): the converted code works on its own, as it must once
// R21b part 2 deletes the patches.
// Run: npx vitest run src/renderer/views/sidebar/overlays-unpatched
import { overlayUiCases, unpatchedBridge } from './overlays-detached-ui.scenarios';

overlayUiCases(unpatchedBridge);
