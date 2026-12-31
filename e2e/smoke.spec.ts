// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Smoke tests of the real app: it starts, draws its shell, opens its main screens and quits, with no network, no agent
// CLI and no git remote. Every test also fails on an uncaught error or a console error in any window (fixtures.ts).
// The screens are told apart by the ids and classes the stylesheets use; the shell's state is read through
// window.__ax.dev, as the run-desktop skill does (src/renderer/app/dev-bridge.ts).
import * as fs from 'node:fs';
import * as path from 'node:path';
import type { Page } from '@playwright/test';
import { launchApp } from './app';
import { expect, test } from './fixtures';
import { SIDEBAR_LISTS } from './sidebar-lists';

declare global {
  // The development bridge of the window (src/renderer/state/bridge.ts), as far as these tests read it.
  interface Window {
    __ax?: { dev?: { app: Record<string, unknown> } };
    /** The app's own calls (src/preload), as far as these tests make them. */
    api: { listTemplates(): Promise<unknown> };
  }
}

/** The sidebar tab the shell says is open. */
const activeTab = (page: Page): Promise<unknown> => page.evaluate(() => window.__ax?.dev?.app.activeTab);

test('starts one window, writes its data folder and quits with code 0', async ({ axiboard }) => {
  const { app, page, dataDir } = axiboard;
  expect(app.windows()).toHaveLength(1);
  await expect(page).toHaveTitle('Axiboard');
  expect(fs.existsSync(path.join(dataDir, 'axiboard.db'))).toBe(true);
  expect(await axiboard.close()).toBe(0);
});

test('draws the shell: sidebar tabs, main area and status bar', async ({ axiboard }) => {
  const { page } = axiboard;
  const tabs = page.locator('#sidebar-tabs .sidebar-tab[data-tab]');
  // The lists first (Plans is in Files), then the pages: Terminals and Stats.
  await expect(tabs).toHaveCount(5);
  expect(await tabs.evaluateAll((all) => all.map((tab) => tab.getAttribute('data-tab')))).toEqual(['projects', 'agents', 'memory', 'sessions', 'stats']);
  await expect(page.locator('#sidebar-tabs .sidebar-tab[data-tab="projects"]')).toHaveClass(/\bactive\b/);
  await expect.poll(() => activeTab(page)).toBe('projects');
  for (const id of ['#sidebar', '#main', '#status-bar', '#projects-content', '.start-page']) await expect(page.locator(id)).toBeVisible();
});

test('switches between Projects, Agents, Files with its Plans, and Terminals', async ({ axiboard }) => {
  const { page } = axiboard;
  for (const { tab, button, content } of SIDEBAR_LISTS) {
    await page.locator(button).click();
    await expect.poll(() => activeTab(page)).toBe(tab);
    await expect(page.locator(content)).toBeVisible();
    await expect(page.locator('#session-overview')).toBeHidden();
  }
  await page.locator('#sidebar-tabs .sidebar-tab[data-tab="sessions"]').click();
  await expect.poll(() => activeTab(page)).toBe('sessions');
  await expect(page.locator('#session-overview')).toBeVisible();
  // The Terminals leave the list of projects and sessions where it is.
  await expect(page.locator('#projects-content')).toBeVisible();
  await expect(page.locator('#memory-content')).toBeHidden();
});

test('opens the global settings and switches their tabs', async ({ axiboard }) => {
  const { page } = axiboard;
  await page.locator('#global-settings-btn').click();
  await expect(page.locator('#settings-viewer')).toBeVisible();
  await expect(page.locator('#settings-viewer-title')).toContainText('Global Settings');
  await expect(page.locator('#sv-pane-application')).toBeVisible();
  await page.locator('#sv-tab-editor').click();
  await expect(page.locator('#sv-tab-editor')).toHaveAttribute('aria-selected', 'true');
  await expect(page.locator('#sv-pane-editor')).toBeVisible();
  await expect(page.locator('#sv-pane-application')).toBeHidden();
});

test('the templates of a project come out of the app into the data folder', async ({ axiboard }) => {
  const { page, dataDir } = axiboard;
  await page.evaluate(() => window.api.listTemplates());
  expect(new Set(fs.readdirSync(path.join(dataDir, 'templates')))).toEqual(new Set(['customer', 'feature', 'research']));
});

test('opens the task manager', async ({ axiboard }) => {
  const { page } = axiboard;
  await page.locator('#task-manager-tab').click();
  await expect(page.locator('#process-viewer')).toBeVisible();
  await expect(page.locator('#process-viewer-title')).toHaveText('Task Manager');
});

test('starts again on the data folder of an earlier run', async ({ home, axiboard }) => {
  expect(await axiboard.close()).toBe(0);
  const again = await launchApp(home);
  try {
    expect(again.app.windows()).toHaveLength(1);
    await expect(again.page.locator('#status-bar')).toBeVisible();
    await expect.poll(() => activeTab(again.page)).toBe('projects');
  } finally {
    expect(await again.close()).toBe(0);
  }
  expect(again.errors).toEqual([]);
});
