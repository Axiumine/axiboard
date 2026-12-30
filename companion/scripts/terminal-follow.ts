// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The terminal page (build-terminal-html.mjs) carries this function as it is
// written here, its types stripped by TypeScript (ES5 out): keep it
// self-contained, and with nothing ES5 lacks at run time.
//
// A terminal is often taller than the phone, and the page shows a part of it.
// The bottom is not where to look when the text is at the top (a new shell, a
// cleared one): the rows under the cursor are empty, and the view would be blank.

/** What of the terminal the function reads (xterm's Terminal has it all). */
interface FollowedTerminal {
  rows: number;
  buffer: {
    active: {
      type: string;
      baseY: number;
      cursorY: number;
      getLine(y: number): { translateToString(trimRight: boolean): string } | undefined;
    };
  };
}
/** The page over the terminal, in pixels: a row, what of it shows, and how far down it goes. */
interface FollowedView {
  rowHeight: number;
  height: number;
  maxTop: number;
}

/**
 * How far down the page rests while it follows the terminal: the newest text is
 * at the bottom of the view, and the cursor is in view. A full-screen program
 * draws the whole screen, so for it that is the bottom.
 */
function restingTop(term: FollowedTerminal, view: FollowedView): number {
  const buffer = term.buffer.active;
  if (buffer.type === 'alternate') return view.maxTop;
  let last = term.rows - 1;
  for (; last > buffer.cursorY; last--) {
    const line = buffer.getLine(buffer.baseY + last);
    if (line && line.translateToString(true).trim()) break;
  }
  // With the last row in use the page goes all the way down, whatever room it has under its rows.
  const bottom = last === term.rows - 1 ? view.maxTop : (last + 1) * view.rowHeight - view.height;
  return Math.max(0, Math.min(bottom, buffer.cursorY * view.rowHeight, view.maxTop));
}

export { restingTop };
