// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The session file panel (file-panel.ts and FilePanelBrowserTree.tsx, installed
// through file-panel-install.ts) against the goldens captured from the legacy
// file-panel.js (testing/golden/r13b/file-panel.capture.test.ts): the same steps
// give the same markup, window.api calls, page log, saved state and console.
// Run: npx vitest run src/renderer/views/files/file-panel.golden.test.tsx
/// <reference types="node" />
process.env.TZ = 'UTC';

import { describe, expect, test, vi } from 'vitest';
import path from 'node:path';
import vm from 'node:vm';
import * as React from 'react';
import { NOW, PAGE_LEXICAL, PAGE_STUBS, SCENARIOS, playScenario } from '../../../../testing/golden/r13b/file-panel.fixtures';
import type { Env } from '../../../../testing/golden/r13b/file-panel.fixtures';
import { installViewer } from '../viewer/install';
import { installFilePanel } from './file-panel-install';
import { installViewer as publishViewerNames } from '../../../../testing/page-names/views/viewer/install';
import { installFilePanel as publishFilePanelNames } from '../../../../testing/page-names/views/files/file-panel-install';
import { golden } from '../../../../testing/golden-api';
import { unchecked } from '../../../../testing/stand-in';

// R23e: the panel and the viewers import what they read; the world gives those as lexical globals of its
// page, so the boundary here is the page's globals: the panel's page is the pre-R23 double, the imported
// helpers read the world's (testing/golden/r13b/file-panel-page-globals.ts).
vi.mock('./file-panel-page', async () => await import('../../../../testing/page-doubles/files-file-panel-page'));
vi.mock('../../ui/icons', async (a) => (await import('../../../../testing/golden/r13b/file-panel-page-globals')).valuesFromGlobals((await a()) as Record<string, unknown>, ['ICONS', 'PICONS']));
vi.mock('../../ui/context-menu', async (a) => ({ ...((await a()) as object), ...(await import('../../../../testing/golden/r13b/file-panel-page-globals')).callsToGlobals(['showContextMenu']) }));
vi.mock('../../ui/prompt-dialog', async (a) => ({ ...((await a()) as object), ...(await import('../../../../testing/golden/r13b/file-panel-page-globals')).callsToGlobals(['showPromptDialog']) }));
vi.mock('../../ui/scrolling-tabs', async (a) => ({ ...((await a()) as object), ...(await import('../../../../testing/golden/r13b/file-panel-page-globals')).callsToGlobals(['bindScrollingTabs']) }));
vi.mock('../../../../shared/src/file-icons', async (a) => (await import('../../../../testing/golden/r13b/file-panel-page-globals')).fileIconsFromGlobals((await a()) as Record<string, unknown>));
vi.mock('../../app/shell/state', async (a) => (await import('../../../../testing/golden/r13b/file-panel-page-globals')).stateFromGlobals((await a()) as Record<string, unknown>));

const GOLDENS = path.join(import.meta.dirname, '../../../../testing/golden/r13b/__goldens__');
const skip = !!golden.missingDeps();

describe('file panel, TypeScript/React twin against the legacy goldens', () => {
  for (const [name, make] of Object.entries(SCENARIOS)) {
    test(name, { skip, timeout: 60_000 }, async () => {
      const scenario = make();
      const env = await golden.renderReact(React.createElement('div'), {
        html: golden.legacyPageHtml('index'),
        results: scenario.results,
        localStorage: scenario.localStorage,
        time: NOW,
        lexical: PAGE_LEXICAL,
      });
      installViewer();
      publishViewerNames();
      new vm.Script(PAGE_STUBS).runInContext(env.dom.getInternalVMContext());
      installFilePanel();
      publishFilePanelNames();
      const steps = await playScenario(unchecked<Env>(env), scenario, (element) => golden.normalizeHtml(unchecked<Node>(element)));
      golden.matchGolden(`file-panel-${name}`, { steps }, { dir: GOLDENS });
      expect(true).toBe(true);
      await env.unmount();
    });
  }
});
