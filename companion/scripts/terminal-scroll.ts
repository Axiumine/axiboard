// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The terminal page (build-terminal-html.mjs) carries this function as it is
// written here, its types stripped by TypeScript (ES5 out): keep it
// self-contained, and with nothing ES5 lacks at run time.
//
// A program on the alternate screen (Claude Code in full screen, OpenCode,
// vim) keeps its history to itself: xterm has no scrollback there, and on the
// computer the wheel goes to the program, which scrolls. A finger has no
// wheel, so a drag turns one, a notch for each row it travels: xterm sends it
// as the program asked for (a mouse report, or the arrow keys without one).

/** What of the page the function uses: how far down it is, and can go. */
interface ScrollPage {
  top(): number;
  maxTop(): number;
  setTop(px: number): void;
  rowHeight(): number;
}
/** Turns the wheel by one row, up (-1) or down (1). */
type Notch = (direction: 1 | -1) => void;

/**
 * Scrolls a program by pixels (down is positive): first the page, over the
 * part of the screen that does not fit, then the program's own history. What
 * is less than a row is kept for the next call; start() forgets it.
 */
function programScroll(page: ScrollPage, notch: Notch): { start(): void; by(px: number): void } {
  let owed = 0;
  return {
    start: function () {
      owed = 0;
    },
    by: function (px: number) {
      const top = page.top();
      const moved = px < 0 ? Math.max(px, -top) : Math.min(px, Math.max(0, page.maxTop() - top));
      if (moved) page.setTop(top + moved);
      owed += px - moved;
      const row = page.rowHeight();
      if (!(row > 0)) return;
      for (; owed >= row; owed -= row) notch(1);
      for (; owed <= -row; owed += row) notch(-1);
    },
  };
}

export { programScroll };
