// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Until when a question of Axiboard's own waits for its answer, in the words of the desktop and of the terminal.

/** A time shorter than this is told in seconds. */
const SHORT_MS = 90_000;

/** "No answer in 40 s counts as a no.", for a question that ends at `expiresAt` and has `left` ms to go. */
function noAnswerText(expiresAt: number, left: number): string {
  const until = left < SHORT_MS ? `in ${Math.ceil(left / 1000)} s` : `by ${new Date(expiresAt).toLocaleTimeString()} (${Math.floor(left / 60_000)} min left)`;
  return `No answer ${until} counts as a no.`;
}

export { noAnswerText };
