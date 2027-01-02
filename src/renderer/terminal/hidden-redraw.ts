// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// --- No drawing for a terminal that is not on screen ---
// Off screen every character measures 0 px and xterm 6.0.0 keeps no 0 in its width cache, so each character it draws there
// costs a layout of the whole page: one terminal behind a long chat took seconds, and a few dozen kept the page's thread
// full. xterm pauses a terminal off screen, but many of its ways to draw do not wait for that: the selection, refreshed
// each time a program turns mouse tracking on; the focus that leaves it, as the chat takes its place; a resize it kept for
// an idle moment; and the rows already asked for when it is hidden, as it learns that it is off screen a frame later. They
// all end in the renderRows of what draws it, so that is where a terminal that cannot be seen stops: it is drawn whole once
// it is back. hidden-redraw.test.tsx runs the real xterm: it fails if an update renames what is read here.

/** What draws the rows: the page itself, or WebGL while the terminal has a context (terminal-gpu.ts). */
interface Renderer {
  renderRows(start: number, end: number): void;
}

/** What is read of xterm's render service (private to xterm). */
interface RenderService {
  _isPaused: boolean;
  _needsFullRefresh: boolean;
  _renderer: { value: Renderer };
  setRenderer(renderer: Renderer): void;
  /** Asks for every row, at the next frame. */
  _fullRefresh(): void;
}

/** What is read of a terminal. */
interface Drawn {
  _core?: { _renderService?: RenderService };
  /** A page that is no browser's has no checkVisibility. */
  element?: Partial<Pick<HTMLElement, 'checkVisibility'>> | undefined;
}

/** Stops `terminal` drawing while it cannot be seen. Call it after terminal.open(). */
export function skipHiddenRedraws(terminal: object): void {
  const drawn: Drawn = terminal;
  const service = drawn._core?._renderService;
  if (!service) return; // a stand-in, or no render service
  // Paused by xterm, or hidden since the last frame, which it does not know yet.
  const isHidden = (): boolean => service._isPaused || drawn.element?.checkVisibility?.() === false;
  let isWaiting = false;
  /** xterm draws it whole after a pause; one hidden and shown again before it was paused is drawn here. */
  const drawLater = (): void => {
    service._needsFullRefresh = true;
    if (isWaiting || service._isPaused) return;
    isWaiting = true;
    requestAnimationFrame(() => {
      isWaiting = false;
      if (!isHidden()) service._fullRefresh();
    });
  };
  const guard = (renderer: Renderer): void => {
    const draw = renderer.renderRows.bind(renderer);
    renderer.renderRows = (start, end) => (isHidden() ? drawLater() : draw(start, end));
  };
  const setRenderer = service.setRenderer.bind(service);
  service.setRenderer = (renderer) => {
    guard(renderer);
    setRenderer(renderer);
  };
  guard(service._renderer.value);
}
