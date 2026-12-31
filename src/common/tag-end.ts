// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Where a tag of HTML ends, read by hand: a regular expression that does it takes super-linear time on tags that never end.

/**
 * The index of the ">" that ends the tag read from `from` (after its name), quoted
 * values read whole; -1 when there is none. `dead` keeps the places that led to
 * none, so that a text is read in linear time: give one set to every tag of it.
 */
function tagEnd(text: string, from: number, dead: Set<number>): number {
  const passed: number[] = [];
  let at = from;
  while (at < text.length && !dead.has(at)) {
    const c = text.charAt(at);
    if (c === '>') return at;
    passed.push(at);
    const closing = c === '"' || c === "'" ? text.indexOf(c, at + 1) : at;
    if (closing < 0) break;
    at = closing + 1;
  }
  for (const place of passed) dead.add(place);
  return -1;
}

export { tagEnd };
