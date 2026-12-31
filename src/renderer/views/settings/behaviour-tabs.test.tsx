// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Run: npx vitest run src/renderer/views/settings/behaviour-tabs.test.tsx
import { afterEach, expect, test } from 'vitest';
import { query, setHtml } from '../../../../testing/test-dom';
import { bindTabs } from './behaviour-tabs';

const TABS = ['general', 'sessions'].map((tab) => `<button class="settings-tab" data-tab="${tab}">${tab}</button><div class="settings-pane" data-tab="${tab}"></div>`).join('');
const pick = (tab: string): void => query(document.body, `.settings-tab[data-tab="${tab}"]`).click();

afterEach(() => setHtml(document.body, ''));

test("the page's title names the section picked", () => {
  setHtml(document.body, `<h1 class="settings-page-title">general</h1>${TABS}`);
  bindTabs(document.body);
  pick('sessions');
  expect(query(document.body, '.settings-page-title').textContent).toBe('sessions');
});

test("a project's page, which has no title, shows the section picked", () => {
  setHtml(document.body, TABS);
  bindTabs(document.body);
  pick('sessions');
  expect(query(document.body, '.settings-pane[data-tab="sessions"]').hidden).toBe(false);
  expect(query(document.body, '.settings-pane[data-tab="general"]').hidden).toBe(true);
});
