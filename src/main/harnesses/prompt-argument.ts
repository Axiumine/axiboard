// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The first prompt of a session, as the positional argument of the CLI that starts it.

/** `prompt` as an argument: one that starts with "-" (a list, say) would be read as an option and stop the start, so it gets a space first. */
function promptArgument(prompt: unknown): string {
  const text = String(prompt);
  return text.startsWith('-') ? ` ${text}` : text;
}

export { promptArgument };
