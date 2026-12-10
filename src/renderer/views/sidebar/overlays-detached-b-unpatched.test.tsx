// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// R21b (b): the same cases as overlays-detached-b.test.tsx with a bridge that
// has none of two-windows.ts's patches: the converted views work on their own,
// as they must once R21b part 2 deletes the patches.
// Run: npx vitest run src/renderer/views/sidebar/overlays-detached-b-unpatched
import { unpatchedBridge } from './overlays-detached-ui.scenarios';
import { overlayBCases } from './overlays-detached-b.scenarios';

overlayBCases(unpatchedBridge);
