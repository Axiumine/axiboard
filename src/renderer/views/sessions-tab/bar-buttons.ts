// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The buttons of the session in focus, moved between the Sessions bar and #terminal-header.

/** Back where #terminal-header has it: before the next of them there, else before the file browser's toggle (or Stop). */
function putBack(button: HTMLElement, controls: HTMLElement, later: readonly string[]): void {
  const after = later.map((other) => document.getElementById(other)).find((node) => node?.parentNode === controls);
  const before = after || document.getElementById('project-files-btn') || document.getElementById('terminal-stop-btn');
  controls.insertBefore(button, before && before.parentNode === controls ? before : null);
}

/** The buttons `ids` into the bar's slot, or back among #terminal-header's controls, in their order. */
export function placeSessionButtons(slot: Element, controls: HTMLElement, ids: readonly string[], inBar: boolean): void {
  for (const id of ids) {
    const button = document.getElementById(id);
    if (!button) continue;
    if (inBar) {
      if (button.parentNode !== slot) slot.appendChild(button);
    } else if (button.parentNode !== controls) {
      putBack(button, controls, ids.slice(ids.indexOf(id) + 1));
    }
  }
}
