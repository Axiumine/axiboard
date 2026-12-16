// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What a finger does on a phone, and a mouse as well on a computer: touch.web.ts.

/** Props that call `run` as soon as a view, or anything in it, is touched. */
export const onTouch = (run: () => void) => ({ onTouchStart: run });

/** Whether the screen is the keyboard: the keys one lacks (Esc, Ctrl, the arrows) are drawn. */
export const useTouchKeys = (): boolean => true;

/** Extra props of a text field with several lines: on a phone it grows by itself. */
export const GROWING_FIELD: object = {};
export const GROWING_STYLE: object = {};
