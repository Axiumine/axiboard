// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// gesture.ts — what a drag does, from the press to the release: it moves with the pointer, ends, or is given up.
export interface Gesture {
  move(event: PointerEvent): void;
  end(event: PointerEvent, isMoved: boolean): void;
  cancel(): void;
}
