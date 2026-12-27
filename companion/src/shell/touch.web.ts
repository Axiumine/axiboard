// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { useSyncExternalStore } from 'react';

// A click is a touch that begins and ends on a mouse button.
export const onTouch = (run: () => void) => ({ onTouchStart: run, onMouseDown: run });

// The main pointer is a finger: a tablet, or a 2-in-1 without its keyboard.
const coarse = window.matchMedia('(pointer: coarse)');
export const useTouchKeys = (): boolean =>
  useSyncExternalStore(
    (changed) => {
      coarse.addEventListener('change', changed);
      return () => coarse.removeEventListener('change', changed);
    },
    () => coarse.matches,
  );

// A browser's field starts two lines tall and keeps its size unless told.
export const GROWING_FIELD: object = { rows: 1 };
export const GROWING_STYLE: object = { fieldSizing: 'content' };
