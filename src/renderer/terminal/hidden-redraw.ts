// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// --- No drawing for a terminal that is not on screen ---
// xterm 6.0.0 redraws every row of a terminal whenever its selection is
// refreshed, which happens each time a program turns mouse tracking on:
// RenderService.handleSelectionChanged does not look at _isPaused, as its other
// drawing paths do. Off screen every character measures 0 px and xterm keeps no
// 0 in its width cache, so each one costs a style recalculation: with a few
// dozen sessions open the page's thread stays full. A paused terminal only
// keeps the selection here, and xterm draws it when it is back on screen.
// hidden-redraw.test.tsx runs the real xterm: it fails if an update renames
// what is read here.

type Row = [number, number] | undefined;

/** What is read of xterm's render service (private to xterm). */
interface RenderService {
  _isPaused: boolean;
  _selectionState: { start: Row; end: Row; columnSelectMode: boolean };
  _needsSelectionRefresh: boolean;
  _needsFullRefresh: boolean;
  handleSelectionChanged(start: Row, end: Row, columnSelectMode: boolean): void;
}

/** Stops `terminal` drawing its selection while off screen. Call it after terminal.open(). */
export function skipHiddenRedraws(terminal: object): void {
  const service = (terminal as { _core?: { _renderService?: RenderService } })._core?._renderService;
  if (!service) return; // a stand-in, or no render service
  const draw = service.handleSelectionChanged.bind(service);
  service.handleSelectionChanged = (start, end, columnSelectMode) => {
    if (!service._isPaused) {
      draw(start, end, columnSelectMode);
      return;
    }
    Object.assign(service._selectionState, { start, end, columnSelectMode });
    service._needsSelectionRefresh = true;
    service._needsFullRefresh = true;
  };
}
