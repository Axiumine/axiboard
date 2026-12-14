// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Visual snapshots of the real app's main screens: each must look as its picture in visual.spec.ts-snapshots/.
//
// Text is drawn with the fonts of the computer, so a picture holds on the computer it was made on only: these tests
// run where AXIBOARD_VISUAL=1, which the release sets on its Linux runner (GitHub's ubuntu-24.04), and the pictures are
// made there by the "Visual baselines" workflow (.github/workflows/visual-baselines.yml), whose artifact is committed
// here. A screen with no picture yet is skipped, with the reason.
import * as fs from 'node:fs';
import type { Page } from '@playwright/test';
import { expect, test } from './fixtures';

interface Screen {
  readonly name: string;
  show(page: Page): Promise<void>;
}

const SCREENS: readonly Screen[] = [
  {
    name: 'sessions',
    show: async (page) => {
      await expect(page.locator('#overview-panel')).toBeVisible();
    },
  },
  {
    name: 'projects',
    show: async (page) => {
      await page.locator('.sidebar-tab[data-tab="projects"]').click();
      await expect(page.locator('#projects-content')).toBeVisible();
    },
  },
  {
    name: 'global-settings',
    show: async (page) => {
      await page.locator('#global-settings-btn').click();
      await expect(page.locator('#sv-pane-application')).toBeVisible();
    },
  },
  {
    name: 'global-settings-editor',
    show: async (page) => {
      await page.locator('#global-settings-btn').click();
      await page.locator('#sv-tab-editor').click();
      await expect(page.locator('#sv-pane-editor')).toBeVisible();
    },
  },
];

// Elsewhere the fonts differ from the pictures' ones: the tests are not even listed.
const VISUAL = process.env.AXIBOARD_VISUAL === '1';

for (const screen of VISUAL ? SCREENS : []) {
  test(`${screen.name} looks as its picture`, async ({ axiboard }, testInfo) => {
    const picture = `${screen.name}.png`;
    // updateSnapshots is 'all' only in the workflow that makes the pictures.
    const making = testInfo.config.updateSnapshots === 'all';
    testInfo.skip(!making && !fs.existsSync(testInfo.snapshotPath(picture)), `no picture of ${screen.name} yet: run the Visual baselines workflow`);
    const { page } = axiboard;
    await page.setViewportSize({ width: 1280, height: 800 });
    await screen.show(page);
    // The caret blinks and the clock of the status bar moves: neither is part of the picture.
    await expect(page).toHaveScreenshot(picture, { animations: 'disabled', caret: 'hide', mask: [page.locator('#status-bar')], maxDiffPixelRatio: 0.002 });
  });
}
