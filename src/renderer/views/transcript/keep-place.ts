// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Where a conversation is scrolled to. Its entries out of sight are not laid out (content-visibility, style.css), which is
// what makes a long one appear at once: their height is a guess until they come near, so a place is an entry and never a
// number of pixels, and it is put right again while the ones in sight take their real height.

/** The frames in which the entries that come into sight take their height. */
const FRAMES = 4;

/** What the user scrolls with. */
const SCROLLS = ['wheel', 'pointerdown', 'keydown'] as const;

/** Calls `put` now and in the next frames, until the user scrolls. */
function settle(body: HTMLElement, put: () => void): void {
  let left = FRAMES;
  const stop = (): void => {
    left = -1;
    for (const type of SCROLLS) body.removeEventListener(type, stop);
  };
  for (const type of SCROLLS) body.addEventListener(type, stop, { passive: true });
  const again = (): void => {
    if (left < 0) return;
    put();
    if (left-- > 0) requestAnimationFrame(again);
    else stop();
  };
  again();
}

/** On the last entry. */
export function stayAtEnd(body: HTMLElement): void {
  settle(body, () => {
    body.scrollTop = body.scrollHeight;
  });
}

/** Remembers the entry at the top of what is in sight; the answer puts it back there once others have come in above it. */
export function keepPlace(body: HTMLElement): () => void {
  const topOf = (entry: Element): number => entry.getBoundingClientRect().top - body.getBoundingClientRect().top;
  const entries = [...body.children];
  // The last one when none is in sight.
  const first = entries.find((entry) => topOf(entry) + entry.getBoundingClientRect().height > 0) ?? entries.at(-1);
  if (!first) return () => undefined;
  // From the end: what comes in is above.
  const fromEnd = entries.length - entries.indexOf(first);
  const top = topOf(first);
  return () =>
    settle(body, () => {
      const entry = body.children[body.children.length - fromEnd];
      if (entry) body.scrollTop += topOf(entry) - top;
    });
}
