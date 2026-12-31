// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// --- Terminal zoom ---
// Ctrl + mouse wheel over a terminal (Cmd too on the Mac; a touchpad pinch also
// arrives as Ctrl + wheel) makes the terminals' text larger or smaller. It is
// apart from the app's own zoom (View menu), and is kept for the next start.
// The file viewers take the same wheel for their text size (viewer-panel.js).
//
// Uses isAtBottom and safeFit of terminal-manager.ts, which imports this
// module: terminal-manager hands them over when it installs (setTerminalFit).
import type { Terminal } from '@xterm/xterm';
import type { FitAddon } from '@xterm/addon-fit';

/** What the zoom needs of terminal-manager when the text size changes. */
export interface TerminalFit {
  isAtBottom(terminal: Terminal): boolean;
  safeFit(entry: ZoomEntry): void;
}

let terminalFit: TerminalFit | null = null;

/** terminal-manager's isAtBottom and safeFit (installTerminalManager; a test gives its own). */
export function setTerminalFit(fit: TerminalFit): void {
  terminalFit = fit;
}

function fitOf(): TerminalFit {
  if (!terminalFit) throw new TypeError('terminal-zoom: no terminal fit (installTerminalManager has not run)');
  return terminalFit;
}

/** What the zoom needs of a terminal the page made (terminal-manager's entry). */
export interface ZoomEntry {
  terminal: Terminal;
  element: HTMLElement;
  fitAddon: FitAddon;
  zoomOnScreen?: boolean;
  zoomQueued?: boolean;
  zoomChange?: number;
}

/** The wheel event fields the zoom reads. */
export interface ZoomWheelEvent {
  deltaY: number;
  deltaMode: number;
  timeStamp: number;
  ctrlKey?: boolean;
  metaKey?: boolean;
  preventDefault(): void;
  stopPropagation(): void;
}

const TERMINAL_FONT_SIZE_KEY = 'terminalFontSize';
const TERMINAL_FONT_SIZE_DEFAULT = 12;
const TERMINAL_FONT_SIZE_MIN = 8;
const TERMINAL_FONT_SIZE_MAX = 32;
const TERMINAL_DEFAULT_ROWS = 24; // what xterm makes a terminal with
// The wheel distance of one more step while a scroll goes on. A mouse notch is
// about 100 to 120, and 33 with Windows set to one line a notch; a touchpad
// pinch sends only a few pixels at a time.
const TERMINAL_ZOOM_WHEEL_STEP = 32;
// After a pause this long the next turn of the wheel steps at once, however
// short: a slow notch on a Mac mouse is only a few pixels.
const TERMINAL_ZOOM_WHEEL_PAUSE_MS = 50;
// A scroll still coasting when Ctrl or Cmd goes down stays a scroll: its events
// come closer together than this.
const TERMINAL_ZOOM_COAST_GAP_MS = 50;

// Every live terminal: { terminal, element, fitAddon }.
const zoomableTerminals = new Set<ZoomEntry>();
let currentTerminalFontSize: number | null = null;

export function clampTerminalFontSize(value: unknown): number {
  const size = Math.round(Number.parseFloat(String(value)));
  if (!Number.isFinite(size)) return TERMINAL_FONT_SIZE_DEFAULT;
  return Math.min(TERMINAL_FONT_SIZE_MAX, Math.max(TERMINAL_FONT_SIZE_MIN, size));
}

/** The text size a terminal is made with. */
export function terminalFontSize(): number {
  if (currentTerminalFontSize === null) {
    let saved: string | null = null;
    try {
      saved = localStorage.getItem(TERMINAL_FONT_SIZE_KEY);
    } catch {
      // No storage: the default size.
    }
    currentTerminalFontSize = clampTerminalFontSize(saved);
  }
  return currentTerminalFontSize;
}

/**
 * The rows a terminal is made with: fewer than xterm's own for larger text. One
 * that its first fit shrinks before xterm draws it can stop following output.
 */
export function terminalInitialRows(): number {
  const scaled = Math.floor((TERMINAL_DEFAULT_ROWS * TERMINAL_FONT_SIZE_DEFAULT) / terminalFontSize());
  return Math.min(TERMINAL_DEFAULT_ROWS, scaled);
}

export function isTerminalZoomWheel(event: { ctrlKey?: boolean; metaKey?: boolean }, mac: boolean): boolean {
  return !!(event.ctrlKey || (mac && event.metaKey));
}

/**
 * Turns wheel events into text size steps: 1 larger (wheel up), -1 smaller,
 * 0 not yet. Never more than one step for one event.
 */
export function createTerminalZoomSteps(): (event: { deltaY: number; deltaMode: number; timeStamp: number }) => number {
  let travelled = 0;
  let direction = 0;
  let lastTime = -Infinity;
  return ({ deltaY, deltaMode, timeStamp }) => {
    const sign = Math.sign(deltaY);
    if (!sign) return 0;
    const paused = timeStamp - lastTime > TERMINAL_ZOOM_WHEEL_PAUSE_MS;
    if (sign !== direction) travelled = 0;
    direction = sign;
    lastTime = timeStamp;
    // Lines and pages (deltaMode 1 and 2) come as small numbers: each is a step.
    travelled += deltaMode ? TERMINAL_ZOOM_WHEEL_STEP : Math.abs(deltaY);
    if (!paused && travelled < TERMINAL_ZOOM_WHEEL_STEP) return 0;
    travelled = 0;
    return -sign;
  };
}

/** Whether the terminal is drawn: xterm draws no hidden or scrolled-away one. */
function isTerminalOnScreen(entry: ZoomEntry): boolean {
  const { element } = entry;
  return !!(entry.zoomOnScreen && element.isConnected && element.clientWidth && element.clientHeight);
}

/**
 * Give a terminal the text size it still lacks and fit it, once a frame however
 * fast the wheel turns. Only on screen: one resized while xterm is not drawing
 * it can stop following its output. The others get the size when they are shown.
 */
function applyTerminalZoom(entry: ZoomEntry): void {
  if (entry.zoomQueued || entry.terminal.options.fontSize === terminalFontSize()) return;
  entry.zoomQueued = true;
  requestAnimationFrame(() => {
    entry.zoomQueued = false;
    if (!isTerminalOnScreen(entry)) return;
    const { element, terminal } = entry;
    try {
      const atBottom = fitOf().isAtBottom(terminal);
      terminal.options.fontSize = terminalFontSize();
      fitOf().safeFit(entry);
      const line = terminal.buffer.active.viewportY;
      // xterm 6 keeps the scroll bar's old position in pixels after the cells
      // change size, and the next turn of the wheel jumps. Scrolling away and
      // back, once it has measured the new cells, puts it right. A line down
      // first: at the very top, going up alone would move nothing. Only the last
      // change does so: an earlier one holds a place that is no longer right.
      const change = (entry.zoomChange = (entry.zoomChange || 0) + 1);
      requestAnimationFrame(() =>
        requestAnimationFrame(() => {
          if (change !== entry.zoomChange || !element.isConnected) return;
          try {
            terminal.scrollLines(1);
            terminal.scrollLines(-terminal.buffer.active.length);
            terminal.scrollToLine(atBottom ? terminal.buffer.active.baseY : line);
          } catch {
            // The terminal was disposed in the meantime: there is nothing to scroll.
          }
        }),
      );
    } catch {
      // The terminal cannot take the size now: it gets it when it is shown again.
    }
  });
}

/** Give every terminal this text size, and keep it. */
export function setTerminalFontSize(value: unknown): void {
  const size = clampTerminalFontSize(value);
  if (size === terminalFontSize()) return;
  currentTerminalFontSize = size;
  try {
    localStorage.setItem(TERMINAL_FONT_SIZE_KEY, String(size));
  } catch {
    // No storage, or a full one: the size holds for this page only.
  }
  for (const entry of zoomableTerminals) applyTerminalZoom(entry);
}

/**
 * A `wheel` listener, to add as capturing and not passive, that gives `onStep`
 * the steps of the zoom wheel and leaves every other wheel event alone.
 * `onWheel` hears the wheel events the zoom takes.
 */
export function createZoomWheelListener({ mac = false, onStep, onWheel }: { mac?: boolean; onStep: (step: number) => void; onWheel?: (() => void) | undefined }): (event: ZoomWheelEvent) => void {
  const steps = createTerminalZoomSteps();
  let scrollTime = -Infinity; // the last event of a scroll that is not a zoom
  return (event) => {
    if (!isTerminalZoomWheel(event, mac) || event.timeStamp - scrollTime <= TERMINAL_ZOOM_COAST_GAP_MS) {
      scrollTime = event.timeStamp;
      return;
    }
    // Taken before what is under the pointer sees it: nothing scrolls (nor does
    // a terminal's program that reads the mouse get it), and Chromium does not
    // take it as a page zoom.
    event.preventDefault();
    event.stopPropagation();
    onWheel?.();
    const step = steps(event);
    if (step) onStep(step);
  };
}

/**
 * The xterm addon that zooms with the wheel over `entry.element`; disposing the
 * terminal takes it away. Load it after `terminal.open`. `onWheel` hears the
 * wheel events the zoom takes.
 */
export function createTerminalZoomAddon(entry: ZoomEntry, { mac = false, onWheel }: { mac?: boolean; onWheel?: () => void } = {}): { activate(): void; dispose(): void } {
  const listener = createZoomWheelListener({
    mac,
    onWheel,
    onStep: (step) => setTerminalFontSize(terminalFontSize() + step),
  });
  let observer: IntersectionObserver | null = null;
  return {
    activate() {
      zoomableTerminals.add(entry);
      entry.element.addEventListener('wheel', listener, { capture: true, passive: false });
      // What xterm itself watches to decide whether to draw.
      observer = new IntersectionObserver((changes) => {
        entry.zoomOnScreen = changes.at(-1)?.isIntersecting === true;
        if (entry.zoomOnScreen) applyTerminalZoom(entry);
      });
      observer.observe(entry.element.querySelector('.xterm-screen') || entry.element);
    },
    dispose() {
      zoomableTerminals.delete(entry);
      entry.element.removeEventListener('wheel', listener, { capture: true });
      observer?.disconnect();
    },
  };
}
