// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import type { Pointer } from './window-state';

// The app's screens are drawn for fingers. Under a mouse they are made smaller,
// to the size of the desktop app's own text and rows (13 px, where a phone has 15);
// with the fingers (a Surface with no keyboard attached) a little larger than
// that, so that everything can still be touched. View › Zoom goes on from there.

const BASE: Record<Pointer, number> = { mouse: 0.85, touch: 0.95 };
const STEP = 1.1;
const LOWEST = -4;
const HIGHEST = 8;

export const clampZoom = (step: unknown): number => (typeof step === 'number' && Number.isFinite(step) ? Math.max(LOWEST, Math.min(HIGHEST, Math.round(step))) : 0);

/** The size of the pages for a pointer, `step` times larger (or smaller) than usual. */
export const zoomFactor = (pointer: Pointer, step: number): number => Math.round(BASE[pointer] * STEP ** clampZoom(step) * 1000) / 1000;
