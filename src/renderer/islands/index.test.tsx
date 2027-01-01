// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { afterAll, describe, expect, test } from 'vitest';
import { byName } from '../../../testing/must';

const w = byName(window);

describe('islands-index entry', () => {
  afterAll(() => {
    delete w.__ax;
    document.body.innerHTML = '';
  });

  // Slow, not racy: the import below transforms and loads every island's module inside the
  // test (2.5 s on an idle machine), which passes vitest's 5 s default on a loaded one, and 30 s on a busy CI machine.
  test('installs window.__ax and publishes no helper as a page global', { timeout: 120_000 }, async () => {
    // No legacy global exists here (no SessionConfig, ICONS, app.js): importing must not throw.
    // The entry renders index.html's containers first (R22a, app/shell/Containers.tsx), unless the page has them: a
    // stand-in keeps this page as empty as it was, so no island finds its elements and needs the preload's api.
    document.body.innerHTML = '<div id="app-container"></div>';
    await import('./index');
    expect(window.__ax?.version).toBe(1);
    // R23g: the pages' code imports its helpers; none is on window by its name (testing/page-names puts them back for the tests).
    for (const name of ['escapeHtml', 'escapeAttr', 'shortProjectPath', 'formatDate', 'harnessLabel', 'setupWindowPin', 'ICONS', 'SessionConfig', 'ActionIcons']) {
      expect(w[name], name).toBeUndefined();
    }
  });
});
