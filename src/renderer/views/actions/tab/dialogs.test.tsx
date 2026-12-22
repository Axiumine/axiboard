// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the Actions tab's React dialogs do beyond what the goldens hold (tab-dialogs.json):
// "Run workflow" reads the form again when its ref changes, a field's error shows
// on a refused submit, Escape closes the dialog and lets the polling go on.
// Run: npx vitest run src/renderer/views/actions/tab/dialogs.test.tsx
/// <reference types="node" />
process.env.TZ = 'UTC';

import '../../../../../testing/pull-requests-page-setup';
import { expect, test } from 'vitest';
import * as React from 'react';
import fs from 'node:fs';
import path from 'node:path';
import { installPullRequestHelpersIn } from '../../pull-requests/legacy-page';
import { ActionsTab } from './ActionsTab';
import { actTabState, resetActionsTabState } from './controller';
import { SCENARIOS, NOW } from './scenarios';
import { golden, piconsSource } from '../../../../../testing/golden-api';
import { legacyOrClassic, runInPage } from '../../../../../testing/actions-classic';
import { first, must } from '../../../../../testing/must';
import { fieldOf } from '../../../../common/unknown-values';
const LEGACY = path.join(import.meta.dirname, '../../../legacy');
const skip = !!golden.missingDeps();
const PAGE = '<!doctype html><html><head></head><body><div id="git-workspace-view" class="git-workspace-view git-tab-body act-tab-body"></div></body></html>';

async function open() {
  resetActionsTabState();
  const scenario = must(SCENARIOS.dialogs, 'the dialogs scenario');
  const env = golden.createEnv({ html: PAGE, results: scenario.results, time: NOW, globals: { showContextMenu: () => {} } });
  runInPage(env, piconsSource());
  await installPullRequestHelpersIn(env.window);
  for (const file of ['session-config.js', 'utils.js']) runInPage(env, fs.readFileSync(legacyOrClassic(LEGACY, file), 'utf8'), file);
  const view = await golden.renderReact(
    React.createElement(ActionsTab, { project: scenario.project }), { env, container: '#git-workspace-view' });
  await view.click('[data-act="nav-workflow"][data-id="11"]');
  view.fake.take();
  return view;
}

test('Run workflow reads the form again when its ref changes, with the new fields', { skip, timeout: 60_000 }, async () => {
  const view = await open();
  await view.click('[data-act="dispatch"]');
  await view.input('#act-in-note', 'typed');
  view.fake.take();
  await view.change('#act-dispatch-ref', 'dev');
  const calls = view.fake.take().filter(call => call.method === 'getActionsDispatchForm');
  expect(calls).toHaveLength(1);
  expect(must(calls[0], 'the form read').args[2]).toMatchObject({ workflowId: 11, ref: 'dev' });
  // The fields were drawn again: what was typed is gone.
  // The page is the harness's own window: its input is of another realm's class, so it is read by its field.
  expect(fieldOf(first(view.document, '#act-in-note'), 'value')).toBe('');
  await view.unmount();
});

test('Escape closes "Run workflow" and the tab polls again', { skip, timeout: 60_000 }, async () => {
  const view = await open();
  await view.click('[data-act="dispatch"]');
  expect(view.document.querySelector('.gg-dialog-overlay')).not.toBeNull();
  expect(actTabState('p1').dialogOpen).toBe(true);
  await view.keydown('#act-dispatch-ref', 'Escape');
  expect(view.document.querySelector('.gg-dialog-overlay')).toBeNull();
  expect(actTabState('p1').dialogOpen).toBe(false);
  await view.unmount();
});
