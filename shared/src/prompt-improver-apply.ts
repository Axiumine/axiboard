// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// prompt-improver-apply.ts — what the Improve prompt window says of the prompt it read from a terminal, and when it may
// not clear that prompt and type the improved one in its place. The desktop's window and the terminal version's both.
//
// Shared with the terminal version (@axiboard/shared): no DOM, no Node.

/** What was read of the CLI's input box (tui-prompt-reader.ts). */
type BoxRead = { text: string; confident: boolean; reason?: string | null };

/** Where the prompt on screen came from. */
function sourceNote(read: BoxRead): string {
  if (read.confident) return read.text ? 'Read from the terminal. Correct it here if needed.' : "The terminal's prompt was empty: write the prompt here.";
  return `${read.reason || "Could not read the terminal's prompt."} Write or paste the prompt here.`;
}

/**
 * Why the box may not be cleared and typed over now; null when it may. `state` is the session's ('attention' while it
 * waits for an answer, 'busy' while it works), `was` what was read before, `now` reads the box again.
 */
function whyNotReplaced(state: string, was: BoxRead, now: () => BoxRead): string | null {
  if (state === 'attention') return 'The CLI is waiting for your answer.';
  if (state === 'busy') return 'The CLI is working: wait for the turn to end, or insert it.';
  if (!was.confident) return "The terminal's prompt could not be read for sure: insert or copy it.";
  const there = now();
  if (!there.confident || there.text !== was.text) return "The terminal's prompt changed since it was read: insert or copy it.";
  return null;
}

export type { BoxRead };
export { sourceNote, whyNotReplaced };
