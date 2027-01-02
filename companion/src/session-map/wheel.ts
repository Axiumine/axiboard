// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A phone has no wheel: wheel.web.ts.
import type { RefObject } from 'react';

import type { Point } from './camera';

export type Wheel = { pan(dx: number, dy: number): void; zoom(factor: number, point: Point): void };

export function useWheel(_over: RefObject<unknown>, _wheel: Wheel): void {}
