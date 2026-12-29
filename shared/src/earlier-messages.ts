// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// earlier-messages.js — the button that loads a conversation's earlier
// messages: how many it offers, and which number a press is on.
//
// A tap (a click) loads the first choice. Held and slid up, the press moves
// through the choices, one every EARLIER_STEP_PX, and loads the one it is let
// go on. Slid down below the button, it loads nothing.
//
// Shared with the phone app (@axiboard/shared): no DOM, no Node.
const EARLIER_STEP = 10;
// The most one call may ask for (read-session-before in the desktop's remote-api.js).
const EARLIER_MAX = 100;
/** How far up the press goes for the next choice. */
const EARLIER_STEP_PX = 26;
/** How far down from where it began a press is called off. */
const EARLIER_CANCEL_PX = 44;

/** How many messages to offer, with `earlier` of them left: 10, 20, 30… to 100, the last one all of them when fewer are left. */
function earlierChoices(earlier: number): number[] {
  const most = Math.min(earlier, EARLIER_MAX);
  const choices: number[] = [];
  for (let count = EARLIER_STEP; count < most; count += EARLIER_STEP) choices.push(count);
  if (most > 0) choices.push(most);
  return choices;
}

/** The choice of a press that is `up` pixels above where it began (negative: below), or null when it is called off. */
function earlierChoiceAt(choices: number[], up: number): number | null {
  if (!choices.length || up <= -EARLIER_CANCEL_PX) return null;
  const step = Math.max(0, Math.floor(up / EARLIER_STEP_PX));
  // The choice of that step, or the last there is; none when `up` is no number.
  return choices.slice(0, step + 1).at(-1) ?? null;
}

function earlierLabel(count: number): string {
  return `Load ${count} earlier message${count === 1 ? '' : 's'}`;
}

export { EARLIER_STEP_PX, EARLIER_CANCEL_PX, earlierChoices, earlierChoiceAt, earlierLabel };
