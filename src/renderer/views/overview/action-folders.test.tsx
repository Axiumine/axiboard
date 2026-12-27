// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The rows of the widgets that are of a folder: Node Knowledge and Preload open on that folder, and not on the one they were left on.
import { beforeEach, expect, test } from 'vitest';
import { knowledgeOf, openPage, page, press, PROJECT } from '../../../../testing/overview-actions-world';
import { takeWantedEnvFolder } from '../project-env/wanted-folder';

const REPO = '/work/shop-api';

beforeEach(() => {
  openPage();
});

test('Node Knowledge opens on the view and on the folder that are named, else as it was left', async () => {
  await press({ op: 'open-tab', tab: 'knowledge', view: 'coverage', repoPath: REPO });
  expect(page.showProjectTab).toHaveBeenLastCalledWith(PROJECT, 'knowledge');
  expect(knowledgeOf(PROJECT)).toEqual({ view: 'coverage', folder: REPO });
  await press({ op: 'open-tab', tab: 'knowledge' });
  expect(knowledgeOf(PROJECT)).toEqual({ view: 'coverage', folder: REPO });
  await press({ op: 'open-tab', tab: 'knowledge', view: 'overview' });
  expect(knowledgeOf(PROJECT)).toEqual({ view: 'overview', folder: REPO });
});

test('Preload is told once which folder to open', async () => {
  await press({ op: 'open-tab', tab: 'env' });
  expect(takeWantedEnvFolder('p1')).toBeUndefined();
  await press({ op: 'open-tab', tab: 'env', repoPath: REPO });
  expect(page.showProjectTab).toHaveBeenLastCalledWith(PROJECT, 'env');
  expect(takeWantedEnvFolder('p1')).toBe(REPO);
  expect(takeWantedEnvFolder('p1')).toBeUndefined();
});
