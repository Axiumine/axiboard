// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The project page's Files tab in TypeScript (files-tab.ts, with React for its
// headers, published by installProjectFilesTab) against the goldens of the legacy
// project-files-view.js: every scenario of files-tab.drive.ts (the tab for a
// project with and without attached folders, expanding and collapsing, opening
// files, every context menu, rename / new / delete with their dialogs,
// clipboard, compare, the Timeline, chats, keyboard, selection, the divider, the
// project's window) gives the same tab HTML, menus and dialogs, window.api calls,
// page calls, alerts and stored keys at every step.
// Goldens: testing/golden/r13a/__goldens__/files-<scenario>.json, captured from the legacy file.
// Run: npx vitest run src/renderer/views/project-files/files-tab.golden.test.tsx
/// <reference types="node" />
process.env.TZ = 'UTC';

import { beforeEach, test, vi } from 'vitest';
import path from 'node:path';
import { createRequire } from 'node:module';
import { SCENARIOS, makeDriver, openPage } from './files-tab.drive';
import type { Golden } from './files-tab.drive';

const require = createRequire(import.meta.url);
const golden = require('../../../../testing/golden/index.js') as Golden & {
  missingDeps(): string;
  matchGolden(name: string, value: unknown, opts?: { dir?: string }): void;
};

const GOLDENS = path.join(import.meta.dirname, '../../../../testing/golden/r13a/__goldens__');
const skip = !!golden.missingDeps();
const TIMEOUT = 60_000;

// Each scenario is a fresh page: give the module fresh state too (editors, clipboard, menus).
beforeEach(() => {
  vi.resetModules();
});

for (const [name, scenario] of Object.entries(SCENARIOS)) {
  test(`project Files tab TypeScript equals legacy: ${name}`, { skip, timeout: TIMEOUT }, async () => {
    const { view, log, project } = await openPage(golden, {
      ...scenario.page,
      install: async () => {
        (await import('../../app/wire/project-page')).wireProjectPage();
        (await import('../../app/wire/shell')).wireShell();
        (await import('../../app/wire/terminal')).wireTerminal();
        const { installProjectFilesTab } = await import('./island');
        installProjectFilesTab();
        (await import('../../../../testing/page-names/views/project-files/island')).installProjectFilesTab();
      },
    });
    try {
      const d = makeDriver(view, log, project);
      await scenario.run(d);
      golden.matchGolden(`files-${name}`, d.rec.snaps, { dir: GOLDENS });
    } finally {
      if (view.unmount) await view.unmount();
      else view.close();
    }
  });
}
