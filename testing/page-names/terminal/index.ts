// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The page globals of terminal/index.ts's installTerminals (index.html's terminal scripts, in their load order), for the
// tests that drive a page by them (testing/page-names/README.md).
import { installTerminalGpu } from './terminal-gpu';
import { installTerminalManager } from './terminal-manager';
import { installTerminalThemes } from './terminal-themes';
import { installTerminalZoom } from './terminal-zoom';
import { pageWindow } from '../publish';
import type { Target } from '../publish';

export function installTerminals(target: Target = pageWindow()): void {
  installTerminalZoom(target);
  installTerminalThemes(target);
  installTerminalGpu(target);
  installTerminalManager(target);
}
