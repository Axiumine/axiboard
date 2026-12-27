// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Fitting a terminal to its container. Apart from terminal-manager.ts, which hands these on to the page, so that the
// registry (registry.ts) fits a terminal it moves without importing the module that makes them.
import type { FitAddon } from '@xterm/addon-fit';
import type { Terminal } from '@xterm/xterm';

/** What fitting a terminal needs of its entry. */
interface FittedTerminal {
  terminal: Terminal;
  element: HTMLElement | undefined;
  fitAddon: FitAddon;
}

// Check whether a terminal is scrolled to the bottom using xterm's buffer API.
export function isAtBottom(terminal: { buffer: { active: { viewportY: number; baseY: number } } }): boolean {
  const buf = terminal.buffer.active;
  return buf.viewportY >= buf.baseY;
}

// Fit terminal to container, subtracting 1 row to avoid partial-row clipping.
export function safeFit(entry: { terminal: Pick<Terminal, 'resize'>; fitAddon: Pick<FitAddon, 'proposeDimensions' | 'fit'> }): void {
  const dims = entry.fitAddon.proposeDimensions();
  if (dims && dims.rows > 1) {
    entry.terminal.resize(dims.cols, dims.rows);
  } else {
    entry.fitAddon.fit();
  }
}

// Fit a terminal that just became visible (from display:none or reparent).
// Defers to requestAnimationFrame so the container has dimensions.
export function fitAndScroll(entry: FittedTerminal): void {
  const wasAtBottom = isAtBottom(entry.terminal);
  requestAnimationFrame(() => {
    // A session stopped between the call and this frame has no renderer left;
    // fitting or scrolling it then throws inside xterm.
    if (!entry.element?.isConnected) return;
    try {
      safeFit(entry);
      if (wasAtBottom) entry.terminal.scrollToBottom();
    } catch {
      /* its renderer went meanwhile: nothing to fit */
    }
  });
}
