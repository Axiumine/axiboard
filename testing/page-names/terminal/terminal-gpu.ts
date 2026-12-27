// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// window.terminalGpu (the page's WebGL budget, made when it is first read) for the tests that drive a page by it
// (testing/page-names/README.md): an accessor over the module's budget, so a stub a test assigns is the one the
// terminals use.
import { pageGpu, setPageGpu } from '../../../src/renderer/terminal/terminal-gpu';
import type { GpuBudget } from '../../../src/renderer/terminal/terminal-gpu';
import { pageWindow, publishAccessor } from '../publish';
import type { Target } from '../publish';

export function installTerminalGpu(target: Target = pageWindow()): void {
  publishAccessor(target, 'terminalGpu', pageGpu, (budget: GpuBudget | undefined) => {
    setPageGpu(budget);
  });
}
