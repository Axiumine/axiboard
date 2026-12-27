// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The page globals of terminal/terminal-zoom.ts (the classic terminal-zoom script's names: terminal-manager, task-runner
// and viewer-panel called them by name), for the tests that drive a page by them (testing/page-names/README.md).
import { clampTerminalFontSize, createTerminalZoomAddon, createTerminalZoomSteps, createZoomWheelListener, isTerminalZoomWheel, setTerminalFontSize, terminalFontSize, terminalInitialRows } from '../../../src/renderer/terminal/terminal-zoom';
import { pageWindow, publishValues } from '../publish';
import type { Target } from '../publish';

export function installTerminalZoom(target: Target = pageWindow()): void {
  publishValues(target, {
    clampTerminalFontSize,
    terminalFontSize,
    terminalInitialRows,
    isTerminalZoomWheel,
    createTerminalZoomSteps,
    setTerminalFontSize,
    createZoomWheelListener,
    createTerminalZoomAddon,
  });
}
