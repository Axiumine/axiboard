// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// shapes.ts — the shapes that can be drawn, by the names that agents and files call them.
//
// Shared with the phone app (@axiboard/shared): no DOM, no Node.

/** The first five are always in sight; the others are behind “More shapes”. */
const SHAPES = ['rect', 'roundRect', 'ellipse', 'diamond', 'triangle', 'parallelogram', 'hexagon', 'cylinder', 'document', 'cloud', 'star', 'arrow', 'callout'] as const;
type ShapeName = (typeof SHAPES)[number];

const isShape = (value: unknown): value is ShapeName => SHAPES.some((name) => name === value);

export type { ShapeName };
export { SHAPES, isShape };
