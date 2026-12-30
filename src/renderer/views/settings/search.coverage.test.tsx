// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The search box of the Settings page: what it finds, where a result leads, how it moves the focus and what its keys do.
// Run over the real page (settings.scenarios.ts), a folder's page too.
import { act } from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { body, dropPage, flip, flushAll, nth, q, qi, resetPage } from './settings.scenarios';
import type { Api } from './settings.scenarios';

vi.mock('../project-page/routing', async () => (await import('./settings.scenarios')).factories.routing());
vi.mock('../overview/overview', async () => (await import('./settings.scenarios')).factories.overview());
vi.mock('../../app/shell/projects', async () => (await import('./settings.scenarios')).factories.projects());
vi.mock('../knowledge/agents', async () => (await import('./settings.scenarios')).factories.agents());

import { SettingsController } from './SettingsPanel';
import { settingsSearchMark, settingsSearchResultsHtml } from './search';
import { must } from '../../../../testing/must';
import { unchecked } from '../../../../testing/stand-in';
import { wireSessions } from '../../app/wire/sessions';

wireSessions();

let api: Api;
let controller: SettingsController | undefined;

beforeEach(() => {
  api = resetPage();
});
afterEach(() => {
  controller?.dispose();
  controller = undefined;
  dropPage();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

async function open(scope = 'global', path?: string): Promise<void> {
  const opened = new SettingsController(body());
  controller = opened;
  await act(() => opened.openSettingsViewer(scope, path));
  await act(async () => {
    await flushAll();
  });
}

const search = (): HTMLInputElement => qi('#sv-search');
const results = (): HTMLElement => q('.settings-search-results');
const status = (): string => q('.settings-search-status').textContent;
const buttons = (): HTMLElement[] => [...results().querySelectorAll<HTMLElement>('.settings-search-result')];
const type = (text: string): void => {
  search().value = text;
  search().dispatchEvent(new Event('input', { bubbles: true }));
};
const key = (target: Element, name: string, init: KeyboardEventInit = {}): KeyboardEvent => {
  const event = new KeyboardEvent('keydown', { key: name, bubbles: true, cancelable: true, ...init });
  target.dispatchEvent(event);
  return event;
};

test('a word is marked in a text, its characters made safe; the results are the two groups as markup', () => {
  expect(settingsSearchMark('Run <b> & "x"', 'b')).toBe('Run &lt;<mark>b</mark>&gt; &amp; &quot;x&quot;');
  expect(settingsSearchMark('Nothing', 'zzz')).toBe('Nothing');
  const entry = (title: string) => ({ field: document.createElement('div'), title, description: `about ${title}`, where: 'Application' });
  const html = settingsSearchResultsHtml({ titles: [entry('Theme')], descriptions: [entry('Accent'), entry('Font')] }, 'th');
  expect(html).toContain('Found in titles');
  expect(html).toContain('<mark>Th</mark>eme');
  expect(html.match(/data-index="(\d)"/g)).toEqual(['data-index="0"', 'data-index="1"', 'data-index="2"']);
  expect(settingsSearchResultsHtml({ titles: [], descriptions: [] }, 'x')).toBe('');
  expect(settingsSearchResultsHtml(unchecked({ titles: [entry('A')] }), 'a')).toContain('Found in titles');
});

test('typing shows the results in place of the settings, with what was found; emptying the box shows them again', async () => {
  await open();
  expect(results().hidden).toBe(true);
  type('theme');
  expect(q('.settings-form').classList.contains('searching')).toBe(true);
  expect(results().hidden).toBe(false);
  expect(buttons().length).toBeGreaterThan(0);
  expect(status()).not.toBe('');
  expect(results().querySelector('mark')?.textContent.toLowerCase()).toBe('theme');
  type('   ');
  expect(q('.settings-form').classList.contains('searching')).toBe(false);
  expect(results().hidden).toBe(true);
});

test('the same words again change nothing', async () => {
  await open();
  type('theme');
  const first = results().innerHTML;
  const said = status();
  type('theme');
  expect(results().innerHTML).toBe(first);
  expect(status()).toBe(said);
  type('zzzzqq');
  expect(buttons()).toHaveLength(0);
  expect(status()).not.toBe(said);
});

test('a result leads to its setting, in its tab, marked for a moment; the search is cleared', async () => {
  vi.useFakeTimers();
  await open();
  type('worktree');
  nth(buttons(), 0).click();
  expect(q('.settings-form').classList.contains('searching')).toBe(false);
  expect(search().value).toBe('');
  expect(q('#sv-tab-agents').classList.contains('active')).toBe(true);
  const field = must(q('#sv-worktree').closest<HTMLElement>('.settings-field'));
  expect(field.classList.contains('settings-field-found')).toBe(true);
  expect(document.activeElement).toBe(field);
  vi.advanceTimersByTime(1000);
  type('worktree');
  nth(buttons(), 0).click();
  vi.advanceTimersByTime(1500);
  expect(field.classList.contains('settings-field-found')).toBe(true);
  vi.advanceTimersByTime(600);
  expect(field.classList.contains('settings-field-found')).toBe(false);
});

test('Enter goes to the first result and ArrowDown to the first button; other keys, and any key with nothing found, do nothing', async () => {
  await open();
  type('qqqzz');
  expect(key(search(), 'Enter').defaultPrevented).toBe(false);
  expect(key(search(), 'ArrowDown').defaultPrevented).toBe(false);
  type('theme');
  expect(key(search(), 'a').defaultPrevented).toBe(false);
  const down = key(search(), 'ArrowDown');
  expect(down.defaultPrevented).toBe(true);
  expect(document.activeElement).toBe(nth(buttons(), 0));
  const enter = key(search(), 'Enter');
  expect(enter.defaultPrevented).toBe(true);
  expect(q('.settings-form').classList.contains('searching')).toBe(false);
});

test('Escape in the box clears it; with the box empty it is left for others; a key during composition is left alone', async () => {
  await open();
  expect(key(search(), 'Escape').defaultPrevented).toBe(false);
  type('theme');
  expect(key(search(), 'Escape', { isComposing: true }).defaultPrevented).toBe(false);
  expect(search().value).toBe('theme');
  const escape = key(search(), 'Escape');
  expect(escape.defaultPrevented).toBe(true);
  expect(search().value).toBe('');
});

test('in the results the arrows move between them, the ends stay, Escape goes back to the box', async () => {
  await open();
  type('theme');
  const all = buttons();
  expect(all.length).toBeGreaterThan(1);
  nth(all, 0).focus();
  expect(key(nth(all, 0), 'ArrowDown').defaultPrevented).toBe(true);
  expect(document.activeElement).toBe(nth(all, 1));
  key(nth(all, 1), 'ArrowUp');
  expect(document.activeElement).toBe(nth(all, 0));
  key(nth(all, 0), 'ArrowUp');
  expect(document.activeElement).toBe(search());
  const last = must(all.at(-1));
  last.focus();
  key(last, 'ArrowDown');
  expect(document.activeElement).toBe(last);
  expect(key(last, 'x').defaultPrevented).toBe(false);
  expect(key(last, 'ArrowDown', { ctrlKey: true }).defaultPrevented).toBe(false);
  expect(key(last, 'ArrowDown', { metaKey: true }).defaultPrevented).toBe(false);
  expect(key(last, 'ArrowDown', { altKey: true }).defaultPrevented).toBe(false);
  search().focus();
  expect(key(results(), 'ArrowDown').defaultPrevented).toBe(false);
  last.focus();
  expect(key(last, 'Escape').defaultPrevented).toBe(true);
  expect(search().value).toBe('');
  expect(document.activeElement).toBe(search());
});

test('a click in the results that is not on a result does nothing', async () => {
  await open();
  type('theme');
  results()
    .querySelector('.settings-section-title')
    ?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
  expect(search().value).toBe('theme');
});

test('the result in focus stays in focus when the list is drawn again, or the nearest one does, or the box takes the focus', async () => {
  await open();
  type('theme');
  const second = nth(buttons(), 1);
  const title = second.querySelector('.settings-label')?.textContent ?? '';
  second.focus();
  // The page changes under the search: a locked toggle's text, which draws the list again.
  act(() => {
    api.getAppVersion?.mockClear();
  });
  type('them');
  const focusedTitle = must(document.activeElement?.closest<HTMLElement>('*')).querySelector('.settings-label')?.textContent ?? '';
  expect(focusedTitle).toBe(title);

  buttons().at(-1)?.focus();
  type('themes');
  expect(document.activeElement === search() || buttons().includes(must(document.activeElement?.closest<HTMLElement>('*')))).toBe(true);
  buttons().at(0)?.focus();
  type('qqqzz');
  expect(document.activeElement).toBe(search());
});

test('a result whose title is gone when the list is drawn again leaves the focus on the nearest one', async () => {
  await open();
  type('font');
  const all = buttons();
  expect(all.length).toBeGreaterThan(1);
  must(all.at(-1)).focus();
  type('code font');
  expect(buttons().length).toBeGreaterThan(0);
  expect(buttons().includes(must(document.activeElement?.closest<HTMLElement>('*')))).toBe(true);
});

test('the page changing while a search is on draws the results again', async () => {
  await open();
  type('kept on');
  expect(buttons()).toHaveLength(0);
  flip(q('.sv-harness-toggle[data-harness="codex"]'));
  await act(async () => {
    await flushAll();
  });
  type('Scan for');
  expect(buttons().length).toBeGreaterThan(0);
});

test('a locked CLI toggle is searched by the description it had, and a setting in a tab or a section that is hidden is not found', async () => {
  api.getPromptImproverSettings?.mockRejectedValue(new Error('no'));
  api.patchSetting?.mockResolvedValue({ ok: true, settings: { disabledHarnesses: ['codex'] } });
  await open();
  flip(q('.sv-harness-toggle[data-harness="codex"]'));
  await act(async () => {
    await flushAll();
  });
  expect(q('.sv-harness-toggle[data-harness="claude"]').closest('.settings-field')?.textContent).toContain('Kept on');
  type('claude sessions');
  expect(buttons().some((b) => b.textContent.includes('Claude Code'))).toBe(true);
  expect(buttons().some((b) => b.textContent.includes('Kept on'))).toBe(false);
  type('improver');
  expect(buttons().every((b) => !b.textContent.includes('Improver prompt'))).toBe(true);
  qi('#sv-app-theme').value = 'dracula';
  qi('#sv-app-theme').dispatchEvent(new Event('change', { bubbles: true }));
  type('accent');
  expect(buttons().every((b) => !b.textContent.includes('Accent Color'))).toBe(true);
});

test("a folder's page is searched without tabs, and a result leads to its setting", async () => {
  vi.useFakeTimers();
  await open('project', '/home/u/demo');
  type('chrome');
  expect(buttons().length).toBeGreaterThan(0);
  nth(buttons(), 0).click();
  expect(q('#sv-chrome').closest('.settings-field')?.classList.contains('settings-field-found')).toBe(true);
  type('chrome');
  expect(nth(buttons(), 0).querySelector('.settings-search-where')?.textContent).not.toBe('');
});

test('a tab bar scrolled so that the chosen tab is out of sight is moved to it', async () => {
  await open();
  const bar = must(q('#sv-tab-improver').parentElement);
  vi.spyOn(q('#sv-tab-improver'), 'getBoundingClientRect').mockReturnValue({ left: 700, right: 900, top: 0, bottom: 20, width: 200, height: 20, x: 700, y: 0, toJSON: () => ({}) });
  vi.spyOn(bar, 'getBoundingClientRect').mockReturnValue({ left: 0, right: 400, top: 0, bottom: 20, width: 400, height: 20, x: 0, y: 0, toJSON: () => ({}) });
  type('improver');
  const hit = buttons().find((b) => b.querySelector('.settings-search-where')?.textContent.includes('Prompt improver'));
  (hit ?? nth(buttons(), 0)).click();
  expect(bar.scrollLeft).toBeGreaterThanOrEqual(0);
});

test('a setting that lost its label or its description, a tab with no text and a section with no title are still searched', async () => {
  await open();
  const version = must(q('#sv-current-version').closest<HTMLElement>('.settings-field'));
  version.querySelector('.settings-description')?.remove();
  must(q('#sv-github-btn').closest('.settings-field')?.querySelector<HTMLElement>('.settings-label')).textContent = '';
  q('#sv-tab-agents').textContent = '';
  q('#sv-licenses-btn').closest('.settings-section')?.querySelector('.settings-section-title')?.remove();
  type('licenses');
  expect(buttons().length).toBeGreaterThan(0);
  type('version');
  expect(buttons().length).toBeGreaterThan(0);
  type('worktree');
  expect(buttons().length).toBeGreaterThan(0);
  type('GitHub');
  expect(buttons().length).toBeGreaterThan(0);
});

test('a group the model draws that the search did not fill is skipped', async () => {
  const groups = unchecked<{ key: string; label: string }[]>((await import('../../../../shared/src/settings-model')).SEARCH_GROUPS);
  groups.push({ key: 'extra', label: 'Extra' });
  try {
    await open();
    type('theme');
    expect(buttons().length).toBeGreaterThan(0);
    expect(results().textContent).not.toContain('Extra');
  } finally {
    groups.pop();
  }
});
