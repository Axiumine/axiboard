// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The text size of the viewers' editors and previews, one value for all of them.

// The text size of every editor and Markdown preview, as steps of one pixel
// from their own size. One value for all of them, remembered, and followed by
// every open editor, in this window and in the others. Changed with A− / A+, or
// Ctrl + wheel (Cmd too on the Mac) over the text.
export const VIEWER_FONT_STEP_KEY = 'viewerFontStep';
export const VIEWER_FONT_STEP_MIN = -4;
export const VIEWER_FONT_STEP_MAX = 12;
export const VIEWER_FONT_STEP_EVENT = 'viewer-font-step';

export function clampViewerFontStep(step: unknown): number {
  const n = Math.round(Number(step));
  return Number.isFinite(n) ? Math.min(VIEWER_FONT_STEP_MAX, Math.max(VIEWER_FONT_STEP_MIN, n)) : 0;
}

export function readViewerFontStep(): number {
  try {
    return clampViewerFontStep(localStorage.getItem(VIEWER_FONT_STEP_KEY) || 0);
  } catch {
    return 0;
  }
}

export function setViewerFontStep(step: unknown): void {
  const value = clampViewerFontStep(step);
  try {
    localStorage.setItem(VIEWER_FONT_STEP_KEY, String(value));
  } catch {
    /* storage is not there: the size is not remembered */
  }
  window.dispatchEvent(new CustomEvent(VIEWER_FONT_STEP_EVENT, { detail: value }));
}
