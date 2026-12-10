// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The page's terminals (index.html): installTerminals makes the subscriptions and listeners the classic terminal
// scripts made when they loaded (terminal-gpu, terminal-manager), in their load order. The link detection is
// shared/src/terminal-links.ts, imported here.
import { installTerminalGpu } from './terminal-gpu';
import { installTerminalManager } from './terminal-manager';

export function installTerminals(): void {
  installTerminalGpu();
  installTerminalManager();
}

export { terminalRegistry } from './registry';
export type { TerminalEntry, TerminalSession } from './terminal-manager';
