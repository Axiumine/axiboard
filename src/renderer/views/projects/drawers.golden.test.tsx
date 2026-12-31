// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The sidebar's drawers (list-*.ts, order-drag.ts, drawers-*.ts, menus-*.ts and menus-ask.tsx) against
// the goldens captured from the legacy ones (testing/golden/r20a/drawers.capture.test.ts, written from
// projects-view.js): the same steps give the same HTML, window.api calls, alerts and what the code
// asked of the other scripts.
// Run: npx vitest run src/renderer/views/projects
/// <reference types="node" />
process.env.TZ = 'UTC';

import { describe, expect, test } from 'vitest';
import { SCENARIOS } from '../../../../testing/golden/r20a/drawers.fixtures';
import { TIMEOUT, runTwin, skip } from './list-golden-driver';
import { wireProjectPage } from '../../app/wire/project-page';
import { wireProjects } from '../../app/wire/projects';
import { wireSessions } from '../../app/wire/sessions';
import { wireShell } from '../../app/wire/shell';
import { wireTerminal } from '../../app/wire/terminal';

wireProjectPage();
wireProjects();
wireSessions();
wireShell();
wireTerminal();

describe('sidebar drawers, TypeScript twin against the legacy goldens', () => {
  for (const [name, scenario] of Object.entries(SCENARIOS)) {
    test(name, { skip, timeout: TIMEOUT }, async () => {
      await expect(runTwin(name, scenario, 'drawers')).resolves.toBeUndefined();
    });
  }
});
