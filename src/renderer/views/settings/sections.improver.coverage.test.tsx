// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Settings sections that draw themselves, second half: the Prompt improver (each setting saved as it changes, changes
// made elsewhere) and the window that edits the improver prompt, with the Markdown editor or a textarea.
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { dropPage, flushAll, nth, resetPage, w } from './settings.scenarios';
import type { Api } from './settings.scenarios';

import { ImproverSection, ImproverStore } from './sections';
import * as ImproverModel from '../../../../shared/src/prompt-improver-model';

let api: Api;

const SETTINGS = { enabled: true, confirm: false, engine: 'session', context: 'recent', recentTurns: 6, models: { claude: 'sonnet', codex: '', opencode: '' }, timeoutSec: 120, template: null };
const INFO = { settings: SETTINGS, defaultTemplate: 'Rewrite {{prompt}}.', clis: ['claude', 'codex'] };

beforeEach(() => { api = resetPage(); });
afterEach(() => { cleanup(); dropPage(); vi.restoreAllMocks(); });

async function draw(info: unknown = INFO): Promise<{ store: ImproverStore; container: HTMLElement }> {
  api.getPromptImproverSettings = vi.fn().mockResolvedValue(info);
  const store = new ImproverStore();
  const view = render(<ImproverSection store={store} />);
  await act(async () => { await store.render(); await flushAll(); });
  return { store, container: view.container };
}
const settle = (): Promise<void> => act(async () => { await flushAll(); });
const change = (el: Element, value: string): void => { (el as HTMLInputElement).value = value; el.dispatchEvent(new Event('change', { bubbles: true })); };
const sel = (container: HTMLElement, selector: string): HTMLElement => container.querySelector(selector) as HTMLElement;

test('a page without the improver, or one that cannot read its settings, has no section to show', async () => {
  const store = new ImproverStore();
  const { container } = render(<ImproverSection store={store} />);
  delete api.getPromptImproverSettings;
  await act(async () => { await store.render(); });
  expect((container.querySelector('#sv-prompt-improver') as HTMLElement).hidden).toBe(true);
  api.getPromptImproverSettings = vi.fn().mockRejectedValue(new Error('no'));
  await act(async () => { await store.render(); });
  expect((container.querySelector('#sv-prompt-improver') as HTMLElement).hidden).toBe(true);
  store.showError('nobody to tell');
});

test('the section draws each setting; the CLI offered are those installed and the one chosen', async () => {
  const { container } = await draw({ ...INFO, settings: { ...SETTINGS, engine: 'opencode', context: 'weird' }, clis: undefined });
  expect((sel(container, '#sv-prompt-improver')).hidden).toBe(false);
  const engine = sel(container, '[data-pi="engine"]') as HTMLSelectElement;
  expect([...engine.options].map(o => o.value)).toEqual(['session', 'opencode']);
  expect(engine.value).toBe('opencode');
  expect((sel(container, '[data-pi="context"]') as HTMLSelectElement).value).toBe('recent');
  expect(sel(container, '[data-pi-act="reset"]')).toBeNull();
  expect(container.querySelectorAll('.pi-model')).toHaveLength(3);
});

test('an engine that is neither installed nor chosen leaves the choice on the first row', async () => {
  const { container } = await draw({ ...INFO, settings: { ...SETTINGS, engine: 'gone' } });
  expect([...(sel(container, '[data-pi="engine"]') as HTMLSelectElement).options].map(o => o.value)).toEqual(['session', 'claude', 'codex']);
  expect((sel(container, '[data-pi="engine"]') as HTMLSelectElement).value).toBe('session');
});

test('a setting saves as it changes: a switch, a choice, a number and a model; a refusal draws the section again', async () => {
  const { container } = await draw();
  const toggle = sel(container, '[data-pi="enabled"]') as HTMLInputElement;
  toggle.checked = false;
  toggle.dispatchEvent(new Event('change', { bubbles: true }));
  await settle();
  expect(api.setPromptImproverSettings).toHaveBeenLastCalledWith({ enabled: false });
  change(sel(container, '[data-pi="engine"]'), 'codex');
  await settle();
  expect(api.setPromptImproverSettings).toHaveBeenLastCalledWith({ engine: 'codex' });
  change(sel(container, '[data-pi="recentTurns"]'), '9');
  await settle();
  expect(api.setPromptImproverSettings).toHaveBeenLastCalledWith({ recentTurns: 9 });
  change(sel(container, '[data-pi-model="codex"]'), ' gpt-5 ');
  await settle();
  expect(api.setPromptImproverSettings).toHaveBeenLastCalledWith({ models: { codex: 'gpt-5' } });

  api.setPromptImproverSettings?.mockResolvedValueOnce({ ok: false, error: 'Between 20 and 600.' });
  change(sel(container, '[data-pi="timeoutSec"]'), '5');
  await settle();
  expect(sel(container, '.pi-settings-error').textContent).toBe('');
  expect((sel(container, '[data-pi="timeoutSec"]') as HTMLInputElement).value).toBe('120');
});

test('a refusal says why, or "Not saved.", and a save that fails to answer too', async () => {
  const { store, container } = await draw();
  api.setPromptImproverSettings?.mockResolvedValueOnce({ ok: false });
  expect(await store.save({ timeoutSec: 1 })).toBe(false);
  expect(sel(container, '.pi-settings-error').textContent).toBe('Not saved.');
  expect(sel(container, '.pi-settings-error').hidden).toBe(false);
  api.setPromptImproverSettings?.mockResolvedValueOnce(null);
  expect(await store.save({ timeoutSec: 1 })).toBe(false);
  api.setPromptImproverSettings?.mockResolvedValueOnce({ ok: false, error: 'Between 20 and 600.' });
  expect(await store.save({ timeoutSec: 1 })).toBe(false);
  expect(sel(container, '.pi-settings-error').textContent).toBe('Between 20 and 600.');
  expect(await store.save({ enabled: false })).toBe(true);
  expect(sel(container, '.pi-settings-error').hidden).toBe(true);
});

function changes() {
  const hold: { cb: (settings: unknown) => void; off: ReturnType<typeof vi.fn> } = { cb: () => {}, off: vi.fn() };
  api.onPromptImproverSettingsChanged = vi.fn((cb: (settings: unknown) => void) => { hold.cb = cb; return hold.off; });
  return hold;
}
const NEXT = { ...SETTINGS, enabled: false, timeoutSec: 60, template: 'Mine' };

test('a change made elsewhere draws the section again, once the section is on the page; the one listener is kept', async () => {
  const on = changes();
  const view = await draw();
  expect(api.onPromptImproverSettingsChanged).toHaveBeenCalledTimes(1);
  document.body.appendChild(view.container);
  act(() => { on.cb(NEXT); });
  expect((sel(view.container, '[data-pi="enabled"]') as HTMLInputElement).checked).toBe(false);
  expect(sel(view.container, '[data-pi-act="reset"]')).not.toBeNull();
  await act(async () => { await view.store.render(); });
  expect(api.onPromptImproverSettingsChanged).toHaveBeenCalledTimes(1);
  view.store.dispose();
  expect(on.off).toHaveBeenCalledTimes(1);
  view.store.dispose();
});

test('a change made elsewhere while the section is not on the page is left alone', async () => {
  const on = changes();
  const view = await draw();
  view.container.remove();
  act(() => { on.cb(NEXT); });
  expect((sel(view.container, '[data-pi="enabled"]') as HTMLInputElement).checked).toBe(true);
});

test('a change made elsewhere while a setting is being edited keeps the focus on its row; one in a part with no row waits', async () => {
  const on = changes();
  const view = await draw();
  document.body.appendChild(view.container);
  const rows = [...view.container.querySelectorAll<HTMLElement>('.settings-field')];
  const row = nth(rows, 3);
  row.tabIndex = -1;
  row.focus();
  act(() => { on.cb(NEXT); });
  expect(document.activeElement).toBe([...view.container.querySelectorAll<HTMLElement>('.settings-field')][3]);

  const outside = view.container.querySelector('.pi-models') as HTMLElement;
  outside.tabIndex = -1;
  outside.focus();
  act(() => { on.cb({ ...NEXT, timeoutSec: 61 }); });
  expect((sel(view.container, '[data-pi="timeoutSec"]') as HTMLInputElement).value).toBe('60');
});

test('Reset to default of an improver prompt that is the user\'s own sets it back and draws the section again; a refusal leaves it', async () => {
  const { container } = await draw({ ...INFO, settings: { ...SETTINGS, template: 'Mine' } });
  api.setPromptImproverSettings?.mockResolvedValueOnce({ ok: false, error: 'No.' });
  fireEvent.click(sel(container, '[data-pi-act="reset"]'));
  await settle();
  expect(sel(container, '[data-pi-act="reset"]')).not.toBeNull();
  fireEvent.click(sel(container, '[data-pi-act="reset"]'));
  await settle();
  expect(api.setPromptImproverSettings).toHaveBeenLastCalledWith({ template: null });
  expect(sel(container, '[data-pi-act="reset"]')).toBeNull();
});

test('a row kept in focus after a draw that has no such row is passed over', async () => {
  const view = await draw();
  act(() => { view.store.draw(500); });
  expect(view.container.querySelectorAll('.settings-field').length).toBeGreaterThan(0);
  act(() => { view.store.draw(0); });
  expect(document.activeElement).toBe(view.container.querySelector('.settings-field'));
  const empty = new ImproverStore();
  empty.draw();
  expect(empty.snap.kind).toBe('none');
});

// ---- The improver prompt's window ----

const editWindow = async (info: unknown = INFO) => {
  const view = await draw(info);
  fireEvent.click(sel(view.container, '[data-pi-act="edit"]'));
  await settle();
  const dialog = document.querySelector('.pi-template-dialog') as HTMLElement;
  return { ...view, dialog, area: dialog.querySelector('textarea') as HTMLTextAreaElement, error: dialog.querySelector('.gg-dialog-error') as HTMLElement };
};

test('without the Markdown editor the prompt is edited in a textarea that starts with the default, or the user\'s own', async () => {
  const first = await editWindow();
  expect(first.area.value).toBe('Rewrite {{prompt}}.');
  expect(document.activeElement).toBe(first.area);
  expect(first.dialog.textContent).toContain('After the prompt the app adds');
  cleanup();
  const own = await editWindow({ ...INFO, settings: { ...SETTINGS, template: 'Mine' } });
  expect(own.area.value).toBe('Mine');
  cleanup();
  const bare = await editWindow({ settings: SETTINGS });
  expect(bare.area.value).toBe(ImproverModel.DEFAULT_TEMPLATE);
  expect(bare.dialog.querySelectorAll('.pi-placeholders code')).toHaveLength(ImproverModel.PLACEHOLDERS.length);
});

test('the placeholders are those the info names', async () => {
  const view = await editWindow({ ...INFO, placeholders: [{ name: '{{x}}', description: 'is x' }] });
  expect([...view.dialog.querySelectorAll('.pi-placeholders code')].map(c => c.textContent)).toEqual(['{{x}}']);
});

test('Save: an empty prompt and one that is too long are refused with the reason; the default saves as none; another prompt saves', async () => {
  const view = await editWindow();
  fireEvent.change(view.area, { target: { value: '   ' } });
  fireEvent.click(sel(view.dialog, '[data-act="save"]'));
  await settle();
  expect(view.error.textContent).toContain('The improver prompt is empty');
  expect(view.error.hidden).toBe(false);
  fireEvent.change(view.area, { target: { value: 'x'.repeat(ImproverModel.MAX_TEMPLATE + 1) } });
  fireEvent.click(sel(view.dialog, '[data-act="save"]'));
  await settle();
  expect(view.error.textContent).toBe(`Longer than ${ImproverModel.MAX_TEMPLATE} characters.`);

  api.setPromptImproverSettings?.mockResolvedValueOnce({ ok: false });
  fireEvent.change(view.area, { target: { value: 'Mine' } });
  fireEvent.click(sel(view.dialog, '[data-act="save"]'));
  await settle();
  expect(view.error.textContent).toBe('Not saved.');

  fireEvent.change(view.area, { target: { value: 'Rewrite {{prompt}}.' } });
  fireEvent.click(sel(view.dialog, '[data-act="save"]'));
  await settle();
  expect(api.setPromptImproverSettings).toHaveBeenLastCalledWith({ template: null });
  expect(document.querySelector('.pi-template-dialog')).toBeNull();
});

test('a prompt of the user\'s own saves as it is, and the dialog closes', async () => {
  const view = await editWindow();
  fireEvent.change(view.area, { target: { value: 'My own {{prompt}}' } });
  fireEvent.click(sel(view.dialog, '[data-act="save"]'));
  await settle();
  expect(api.setPromptImproverSettings).toHaveBeenLastCalledWith({ template: 'My own {{prompt}}' });
  expect(document.querySelector('.pi-template-dialog')).toBeNull();
});

test('Reset to default puts the default in the editor; Cancel and Escape close without saving; the cm-save event saves', async () => {
  const view = await editWindow({ ...INFO, settings: { ...SETTINGS, template: 'Mine' } });
  fireEvent.click(sel(view.dialog, '[data-act="default"]'));
  expect(view.area.value).toBe('Rewrite {{prompt}}.');
  fireEvent.click(sel(view.dialog, '[data-act="cancel"]'));
  expect(document.querySelector('.pi-template-dialog')).toBeNull();
  expect(api.setPromptImproverSettings).not.toHaveBeenCalled();

  fireEvent.click(sel(view.container, '[data-pi-act="edit"]'));
  await settle();
  const key = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true });
  act(() => { document.dispatchEvent(key); });
  expect(key.defaultPrevented).toBe(true);
  expect(document.querySelector('.pi-template-dialog')).toBeNull();

  fireEvent.click(sel(view.container, '[data-pi-act="edit"]'));
  await settle();
  const again = document.querySelector('.pi-template-dialog') as HTMLElement;
  document.dispatchEvent(new KeyboardEvent('keydown', { key: 'a', bubbles: true, cancelable: true }));
  expect(document.querySelector('.pi-template-dialog')).not.toBeNull();
  (again.querySelector('.pi-template-host') as HTMLElement).dispatchEvent(new Event('cm-save', { bubbles: true }));
  await settle();
  expect(api.setPromptImproverSettings).toHaveBeenLastCalledWith({ template: 'Mine' });
});

test('with the Markdown editor the prompt is edited in it, and its text is what saves', async () => {
  let text = '';
  const view = { focus: vi.fn() };
  w.createCodeEditor = vi.fn((_el: HTMLElement, options: { doc: string }) => { text = options.doc; return view; });
  w.cmGetText = vi.fn(() => text);
  w.cmSetText = vi.fn((_view: unknown, value: string) => { text = value; });
  const window_ = await editWindow({ ...INFO, settings: { ...SETTINGS, template: 'Mine' } });
  expect(window_.dialog.querySelector('textarea')).toBeNull();
  expect(w.createCodeEditor).toHaveBeenCalledWith(expect.any(HTMLElement), { doc: 'Mine', language: 'markdown', wrap: true });
  expect(view.focus).toHaveBeenCalledTimes(1);
  fireEvent.click(sel(window_.dialog, '[data-act="default"]'));
  expect(text).toBe('Rewrite {{prompt}}.');
  text = 'From the editor';
  fireEvent.click(sel(window_.dialog, '[data-act="save"]'));
  await settle();
  expect(api.setPromptImproverSettings).toHaveBeenLastCalledWith({ template: 'From the editor' });
  delete w.createCodeEditor;
  delete w.cmGetText;
  delete w.cmSetText;
});

test('an editor view that cannot take the focus is used all the same', async () => {
  w.createCodeEditor = vi.fn(() => ({}));
  w.cmGetText = vi.fn(() => 'x');
  w.cmSetText = vi.fn();
  const window_ = await editWindow();
  fireEvent.click(sel(window_.dialog, '[data-act="cancel"]'));
  expect(document.querySelector('.pi-template-dialog')).toBeNull();
  delete w.createCodeEditor;
  delete w.cmGetText;
  delete w.cmSetText;
});

test('with no default prompt in the info the model\'s default is what resets and what saves as none', async () => {
  const view = await editWindow({ settings: { ...SETTINGS, template: 'Mine' } });
  fireEvent.click(sel(view.dialog, '[data-act="default"]'));
  expect(view.area.value).toBe(ImproverModel.DEFAULT_TEMPLATE);
  fireEvent.click(sel(view.dialog, '[data-act="save"]'));
  await settle();
  expect(api.setPromptImproverSettings).toHaveBeenLastCalledWith({ template: null });
});

test('the dialog\'s buttons do nothing for a prompt window that has gone', async () => {
  const view = await editWindow();
  fireEvent.click(screen.getByText('Cancel'));
  expect(view.container.querySelector('#sv-prompt-improver')).not.toBeNull();
});
