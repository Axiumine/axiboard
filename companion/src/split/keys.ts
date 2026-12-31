// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The keys that move between panes are a computer's (keys.web.ts).
import type { TileSide } from '@axiboard/shared/tile-layout-types';

export function usePaneKeys(_move: ((side: TileSide) => void) | null): void {}
