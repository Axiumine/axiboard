// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A press that counts once. After it another button may be where this one was:
// "Go on" where "Pause" was, the next step's "Done"; and the second press of a
// double click would land on it.
import type { MouseEvent } from 'react';

export const once =
  (does: () => void) =>
  (event: MouseEvent): void => {
    if (event.detail < 2) does();
  };
