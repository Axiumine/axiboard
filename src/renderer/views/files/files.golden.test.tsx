// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Files tab (files-view.ts, files-list.ts) and the project note panel
// (note-panel.ts), installed through install.ts, against the goldens captured
// from the legacy files-view.js / note-panel.js
// (testing/golden/r13b/files.capture.test.ts): the same steps give the same
// list markup, viewers, saved choices, calls the page was told of, window.api
// calls, dialogs and console output.
// Run: npx vitest run src/renderer/views/files
/// <reference types="node" />
process.env.TZ = 'UTC';

import { describe, expect, test, vi } from 'vitest';
import path from 'node:path';
import vm from 'node:vm';
import { createRequire } from 'node:module';
import * as React from 'react';
import { FILES_SCENARIOS, NOTE_SCENARIOS, NOW, PAGE_NAMES, PAGE_STUBS, pageHtml, playScenario } from '../../../../testing/golden/r13b/files.fixtures';
import type { Env, Scenario } from '../../../../testing/golden/r13b/files.fixtures';

// R23e: page.ts imports the modules it reads; the worlds stub them on window, so the page here reads window.
vi.mock('./page', async () => await import('../../../../testing/golden/r13b/files-page-window'));

const require = createRequire(import.meta.url);
const golden = require('../../../../testing/golden/index.js');
const GOLDENS = path.join(import.meta.dirname, '../../../../testing/golden/r13b/__goldens__');
const skip = !!golden.missingDeps();

function twins(prefix: string, scenarios: Record<string, () => Scenario>, roots: string[]): void {
  describe(`${prefix}: TypeScript twin against the legacy goldens`, () => {
    for (const [name, make] of Object.entries(scenarios)) {
      test(name, { skip, timeout: 60_000 }, async () => {
        vi.resetModules();
        const scenario = make();
        const env = await golden.renderReact(React.createElement('div'), {
          html: pageHtml(), results: scenario.results, localStorage: scenario.localStorage, time: NOW,
          dialogs: { confirm: scenario.confirm ?? true },
          lexical: PAGE_NAMES,
        });
        new vm.Script(PAGE_STUBS).runInContext(env.dom.getInternalVMContext());
        const { installFiles, installNotePanel } = await import('./install');
        installFiles();
        installNotePanel();
        const names = await import('../../../../testing/page-names/views/files/install');
        names.installFiles();
        names.installNotePanel();
        const steps = await playScenario(env as Env, scenario, value => golden.cloneArg(value), roots);
        golden.matchGolden(`${prefix}-${name}`, { steps }, { dir: GOLDENS });
        expect(true).toBe(true);
        await env.unmount();
      });
    }
  });
}

twins('files', FILES_SCENARIOS, ['#memory-content']);
twins('note', NOTE_SCENARIOS, ['.note-float', '#note-window-body', '#note-window-body-2']);
