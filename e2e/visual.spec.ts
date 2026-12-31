// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Visual snapshots of the real app's main screens: each must look as its picture in visual.spec.ts-snapshots/.
//
// Text is drawn with the fonts of the computer, so a picture holds on the computer it was made on only: these tests
// run where AXIBOARD_VISUAL=1, which the release sets on its Linux runner (GitHub's ubuntu-24.04), and the pictures are
// made there by the "Visual baselines" workflow (.github/workflows/visual-baselines.yml), whose artifact is committed
// here. A screen with no picture fails.
import * as fs from 'node:fs';
import type { Page } from '@playwright/test';
import { expect, test } from './fixtures';
import { PICTURES, type Picture } from './visual-pictures';

/** How each screen is reached. */
const SHOW: Readonly<Record<Picture, (page: Page) => Promise<void>>> = {
  sessions: async (page) => {
    await page.locator('#sidebar-tabs .sidebar-tab[data-tab="sessions"]').click();
    await expect(page.locator('#session-overview')).toBeVisible();
  },
  projects: async (page) => {
    await page.locator('#sidebar-tabs .sidebar-tab[data-tab="projects"]').click();
    await expect(page.locator('#projects-content')).toBeVisible();
  },
  'global-settings': async (page) => {
    await page.locator('#global-settings-btn').click();
    await expect(page.locator('#sv-pane-application')).toBeVisible();
  },
  'global-settings-editor': async (page) => {
    await page.locator('#global-settings-btn').click();
    await page.locator('#sv-tab-editor').click();
    await expect(page.locator('#sv-pane-editor')).toBeVisible();
  },
};

// Elsewhere the fonts differ from the pictures' ones: the tests are not even listed.
const VISUAL = process.env.AXIBOARD_VISUAL === '1';

for (const name of VISUAL ? PICTURES : []) {
  test(`${name} looks as its picture`, async ({ axiboard }, testInfo) => {
    const picture = `${name}.png`;
    // updateSnapshots is 'all' only in the workflow that makes the pictures.
    const making = testInfo.config.updateSnapshots === 'all';
    expect(making || fs.existsSync(testInfo.snapshotPath(picture)), `no picture of ${name}: run the Visual baselines workflow and commit what it makes`).toBe(true);
    const { page } = axiboard;
    await page.setViewportSize({ width: 1280, height: 800 });
    await SHOW[name](page);
    // Not part of the picture: the caret, which blinks, the clock of the status bar, and the two icons of the sidebar
    // with the memory in use and the app's version, which change from one run, or one release, to the next.
    const changing = [page.locator('#status-bar'), page.locator('#task-manager-tab'), page.locator('#global-settings-btn')];
    await expect(page).toHaveScreenshot(picture, { animations: 'disabled', caret: 'hide', mask: changing, maxDiffPixelRatio: 0.002 });
  });
}
