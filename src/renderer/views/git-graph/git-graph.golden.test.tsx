// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Git Graph tab in TypeScript + React (views/git-graph, published by
// installGitGraph) against the goldens of the legacy tab
// (project-git-graph-view.js, git-graph-render.js, git-graph-layout.js):
// every scenario of golden-scenarios.ts, driven by golden-drive.ts, gives the
// same tab HTML, overlays, window.api calls, page calls and stored gitGraph.*
// keys at every step. Goldens: testing/golden/r12/__goldens__/git-graph-*.json,
// captured from the legacy tab (git-graph-legacy.capture.test.tsx).
// Run: npx vitest run src/renderer/views/git-graph/git-graph.golden.test.tsx
/// <reference types="node" />
process.env.TZ = 'UTC';

import { beforeEach, test, vi } from 'vitest';
import path from 'node:path';
import { createRequire } from 'node:module';
import { SCENARIOS } from './golden-scenarios';
import { drive, openView } from './golden-drive';
import type { Golden } from './golden-drive';

const require = createRequire(import.meta.url);
const golden = require('../../../../testing/golden/index.js') as Golden & {
  missingDeps(): string;
  matchGolden(name: string, value: unknown, opts?: { dir?: string }): void;
};

const GOLDENS = path.join(import.meta.dirname, '../../../../testing/golden/r12/__goldens__');
const skip = !!golden.missingDeps();
const TIMEOUT = 60_000;

// Each scenario is a fresh page for the legacy tab: give the island fresh
// modules too (the tab states, the watcher bound once per page).
beforeEach(() => { vi.resetModules(); });

for (const name of Object.keys(SCENARIOS)) {
  test(`git graph React equals legacy: ${name}`, { skip, timeout: TIMEOUT }, async () => {
    const view = await openView(golden, name, { react: true });
    try {
      const snapshots = await drive(view, name);
      golden.matchGolden(`git-graph-${name}`, snapshots, { dir: GOLDENS });
    } finally {
      if (view.unmount) await view.unmount();
      view.close();
    }
  });
}
