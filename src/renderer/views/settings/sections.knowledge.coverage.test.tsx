// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Settings sections that draw themselves, first half: Editor and Node Knowledge (what is found, what CBM's settings
// say, saving each, following changes made elsewhere, and the buttons).
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { dropPage, flushAll, nth, resetPage, stubs, w } from './settings.scenarios';
import type { Api } from './settings.scenarios';

vi.mock('../knowledge/agents', async () => (await import('./settings.scenarios')).factories.agents());

import { EditorFields, EditorSection, KnControl, KnowledgeSection, KnowledgeStore, knRenderGlobalSettings, knShowConfigValues } from './sections';
import { callsOf, first, must } from '../../../../testing/must';
import { unchecked } from '../../../../testing/stand-in';

let api: Api;

beforeEach(() => { api = resetPage(); });
afterEach(() => { cleanup(); dropPage(); vi.restoreAllMocks(); });

const drawn = async (store: KnowledgeStore, options?: { follow?: (cb: (event: { reason?: string }) => Promise<void> | void) => void }): Promise<void> => {
  await act(async () => { await store.render(options); await flushAll(); });
};
const FOUND = { found: { version: '0.6.0', source: 'path', ok: true, path: '/bin/cbm' }, minimum: '0.5.0', pinned: '0.6.0' };
const binaryCalls = (): unknown[][] => callsOf(must(api.getKnowledgeBinary));
const binary = (value: unknown) => api.getKnowledgeBinary?.mockResolvedValue({ binary: value });

test('the editor section draws a switch for each preference the editor has; without a listener a switch still works', () => {
  expect(EditorFields({ prefs: [] })).toBeNull();
  expect(EditorFields({ prefs: [{ name: 'unknown', label: 'U', on: true }] })).toBeNull();
  const { container } = render(<EditorFields prefs={[{ name: 'minimap', label: 'Minimap', on: true }]} />);
  const box = container.querySelector<HTMLInputElement>('.sv-editor-pref');
  expect(box?.checked).toBe(true);
  box?.dispatchEvent(new Event('change', { bubbles: true }));
  const calls: unknown[][] = [];
  cleanup();
  const again = render(<EditorFields prefs={[{ name: 'minimap', label: 'Minimap', on: false }]} onToggle={(...args) => { calls.push(args); }} />);
  const second = must(again.container.querySelector<HTMLInputElement>('.sv-editor-pref'));
  second.checked = true;
  second.dispatchEvent(new Event('change', { bubbles: true }));
  expect(calls).toEqual([['minimap', true]]);
});

test('the editor section without the editor is empty; with preferences none of which it knows it is hidden', () => {
  const none = render(<EditorSection />);
  expect(none.container.querySelector('#sv-editor')?.children).toHaveLength(0);
  cleanup();
  w.cmEditorPrefs = { names: () => ['other'], label: () => 'Other', get: () => true, set: vi.fn(), onChange: () => () => {} };
  const unknown = render(<EditorSection />);
  expect((first(unknown.container, '#sv-editor')).hidden).toBe(true);
  delete w.cmEditorPrefs;
});

test('a store that was never drawn has nothing to show values in', () => {
  expect(() => new KnowledgeStore().showValues(null)).not.toThrow();
});

test('the editor section follows the editor\'s preferences and passes a switch on to it', () => {
  const listeners: (() => void)[] = [];
  const state: Record<string, boolean> = { minimap: true };
  const set = vi.fn((name: string, on: boolean) => { state[name] = on; });
  w.cmEditorPrefs = { names: () => ['minimap'], label: () => 'Minimap', get: (name: string) => state[name], set, onChange: (fn: () => void) => { listeners.push(fn); return () => {}; } };
  const { container } = render(<EditorSection />);
  const box = must(container.querySelector<HTMLInputElement>('.sv-editor-pref'));
  box.checked = false;
  box.dispatchEvent(new Event('change', { bubbles: true }));
  expect(set).toHaveBeenCalledWith('minimap', false);
  state.minimap = true;
  listeners.forEach(l => l());
  expect(box.checked).toBe(true);
  delete w.cmEditorPrefs;
});

test('the knowledge settings of one element are drawn by one store, again and again', async () => {
  const el = document.createElement('div');
  document.body.appendChild(el);
  const first = knRenderGlobalSettings(el);
  const second = knRenderGlobalSettings(el, { follow: () => {} });
  await act(async () => { await Promise.all([first, second]); });
  expect(api.getKnowledgeBinary).toHaveBeenCalledTimes(2);
});

test('the store says nothing without its element; with it, the line shows and marks an error', async () => {
  const store = new KnowledgeStore();
  store.say('lost');
  const { container } = render(<KnowledgeSection store={store} />);
  expect(container.querySelector('#sv-knowledge')?.textContent).toBe('');
  await drawn(store);
  store.say('Saved.');
  const saved = first(container, '[data-kn-saved]');
  expect(saved.textContent).toBe('Saved.');
  store.say('Bad', true);
  expect(saved.classList.contains('kn-error-text')).toBe(true);
  store.say('Fine');
  expect(saved.classList.contains('kn-error-text')).toBe(false);
  store.showValues(null);
});

test('a program not found is offered for download; too old says so; an update is announced; its settings need a working one', async () => {
  binary({ minimum: '0.5.0', canDownload: true });
  const store = new KnowledgeStore();
  const { container } = render(<KnowledgeSection store={store} />);
  await drawn(store);
  expect(container.textContent).toContain('Not found. The Node Knowledge tab can download  into');
  expect(container.querySelector('[data-kn-act="download"]')).not.toBeNull();
  expect(container.querySelector('[data-kn-act="agents"]')).toBeNull();
  expect(container.querySelector('.kn-settings-note')).toBeNull();

  binary({ found: { version: '0.1.0', source: 'path', ok: false, path: '/old' }, minimum: '0.5.0', updateAvailable: true, latest: '0.7.0' });
  await drawn(store);
  expect(container.textContent).toContain('too old: 0.5.0 or later');
  expect(container.textContent).toContain('0.7.0 is out');
  expect(container.querySelector('[data-kn-act="download"]')).toBeNull();

  binary({ found: { version: '0.6.0', source: 'something-new', ok: true } });
  await drawn(store);
  expect(container.querySelector('.kn-mono')).not.toBeNull();

  binary({ pinned: '0.6.0', installDir: '/opt/cbm' });
  await drawn(store);
  expect(container.textContent).toContain('download 0.6.0 into /opt/cbm');
  expect(container.querySelector('[data-kn-act="download"]')).toBeNull();

  api.getKnowledgeBinary?.mockResolvedValue(null);
  await drawn(store);
  expect(container.textContent).toContain('Not found.');
});

test('a refused setting whose key CBM does not list is shown empty; with no settings read the controls are left', async () => {
  const store = new KnowledgeStore();
  const { container } = render(<KnowledgeSection store={store} />);
  await drawn(store);
  store.values = {};
  const limit = must(container.querySelector<HTMLInputElement>('#sv-kn-auto_index_limit'));
  api.setKnowledgeConfig?.mockResolvedValueOnce({ error: 'No.' });
  limit.value = '3';
  limit.dispatchEvent(new Event('change', { bubbles: true }));
  await act(async () => { await flushAll(); });
  expect(limit.value).toBe('');

  binary({ minimum: '1' });
  await drawn(store);
  expect(store.values).toBeNull();
  store.showValues(null);
});

test('a program whose settings cannot be read has none to show', async () => {
  api.getKnowledgeConfig?.mockResolvedValue({ error: 'unreadable', values: {}, keys: {} });
  const store = new KnowledgeStore();
  const { container } = render(<KnowledgeSection store={store} />);
  await drawn(store);
  expect(container.querySelector('.kn-settings-note')).toBeNull();
  api.getKnowledgeConfig?.mockResolvedValue(null);
  await drawn(store);
  expect(container.querySelector('.kn-settings-note')).toBeNull();
  expect(container.querySelector('[data-kn-act="agents"]')).not.toBeNull();
});

test('a drawing that another drawing overtook stops at its next wait', async () => {
  let release: (value: unknown) => void = () => {};
  api.getKnowledgeBinary?.mockReturnValueOnce(new Promise((resolve) => { release = resolve; }));
  const store = new KnowledgeStore();
  render(<KnowledgeSection store={store} />);
  const slow = store.render();
  await drawn(store);
  await act(async () => { release({ binary: FOUND }); await slow; });
  expect(api.getKnowledgeConfig).toHaveBeenCalledTimes(1);

  let late: (value: unknown) => void = () => {};
  api.getKnowledgeConfig?.mockReturnValueOnce(new Promise((resolve) => { late = resolve; }));
  const second = store.render();
  await act(async () => { await flushAll(); });
  const third = store.render();
  await act(async () => { late({ values: {}, keys: {} }); await Promise.all([second, third]); });
  expect(api.getKnowledgeConfig).toHaveBeenCalledTimes(3);
});

test('the controls: a switch, a choice with its value or without, a limit that says "off", a plain field', () => {
  const noop = vi.fn();
  const keys = { a: 'bool', b: ['x', 'y'], c: 'limit', d: 'number' };
  const view = render(<><KnControl fieldKey="a" value="true" keys={keys} onChange={noop} /><KnControl fieldKey="b" value="y" keys={keys} onChange={noop} /><KnControl fieldKey="c" value={undefined} keys={keys} onChange={noop} /><KnControl fieldKey="d" value="5" keys={keys} onChange={noop} /></>);
  expect(view.container.querySelector<HTMLInputElement>('#sv-kn-a')?.checked).toBe(true);
  expect(view.container.querySelector<HTMLSelectElement>('#sv-kn-b')?.value).toBe('y');
  expect(view.container.querySelector<HTMLInputElement>('#sv-kn-c')?.placeholder).toBe('off');
  expect(view.container.querySelector<HTMLInputElement>('#sv-kn-c')?.value).toBe('');
  expect(view.container.querySelector<HTMLInputElement>('#sv-kn-d')?.getAttribute('placeholder')).toBeNull();
  cleanup();
  const other = render(<KnControl fieldKey="b" value="zzz" keys={keys} onChange={noop} />);
  expect(other.container.querySelector<HTMLSelectElement>('#sv-kn-b')?.value).toBe('x');
});

test('each setting saves as it changes, and says what it saved; a refusal puts a typed value back', async () => {
  const store = new KnowledgeStore();
  const { container } = render(<KnowledgeSection store={store} />);
  await drawn(store);
  const watch = must(container.querySelector<HTMLInputElement>('#sv-kn-auto_watch'));
  watch.checked = false;
  watch.dispatchEvent(new Event('change', { bubbles: true }));
  await act(async () => { await flushAll(); });
  expect(api.setKnowledgeConfig).toHaveBeenCalledWith('auto_watch', 'false');
  expect(container.querySelector('[data-kn-saved]')?.textContent).toBe('Saved auto watch.');

  const limit = must(container.querySelector<HTMLInputElement>('#sv-kn-auto_index_limit'));
  api.setKnowledgeConfig?.mockResolvedValueOnce({ error: 'Not a number.' });
  limit.value = ' abc ';
  limit.dispatchEvent(new Event('change', { bubbles: true }));
  await act(async () => { await flushAll(); });
  expect(limit.value).toBe('100');
  expect(container.querySelector('[data-kn-saved]')?.textContent).toBe('Not a number.');

  api.setKnowledgeConfig?.mockResolvedValueOnce({ error: 'No.' });
  watch.checked = true;
  watch.dispatchEvent(new Event('change', { bubbles: true }));
  await act(async () => { await flushAll(); });
  expect(watch.checked).toBe(true);

  api.setKnowledgeConfig?.mockResolvedValueOnce(null);
  limit.value = '7';
  limit.dispatchEvent(new Event('change', { bubbles: true }));
  await act(async () => { await flushAll(); });
  expect(store.values).toBeNull();
  api.setKnowledgeConfig?.mockResolvedValueOnce({ error: 'Nope.' });
  limit.value = '9';
  limit.dispatchEvent(new Event('change', { bubbles: true }));
  await act(async () => { await flushAll(); });
  expect(limit.value).toBe('9');
});

test('the Lens port defaults to 9749 and saves with the others', async () => {
  const store = new KnowledgeStore();
  const { container } = render(<KnowledgeSection store={store} />);
  await drawn(store);
  const port = must(container.querySelector<HTMLInputElement>('[data-kn-key="ui_port"]'));
  expect(port.value).toBe('9749');
  port.value = '9000';
  port.dispatchEvent(new Event('change', { bubbles: true }));
  await act(async () => { await flushAll(); });
  expect(api.setKnowledgeConfig).toHaveBeenCalledWith('ui_port', '9000');
});

test('a saved field shows the value CBM kept, unless more was typed in it meanwhile', async () => {
  const store = new KnowledgeStore();
  const { container } = render(<KnowledgeSection store={store} />);
  await drawn(store);
  const limit = must(container.querySelector<HTMLInputElement>('#sv-kn-auto_index_limit'));
  const type = async (value: string, then?: () => void): Promise<void> => {
    limit.focus();
    limit.value = value;
    limit.dispatchEvent(new Event('change', { bubbles: true }));
    then?.();
    await act(async () => { await flushAll(); });
  };
  api.setKnowledgeConfig?.mockResolvedValue({ values: { auto_index_limit: '2147483647' } });
  await type('99999999999');
  expect(limit.value).toBe('2147483647');
  await type('99999999999', () => { limit.value = '12'; });
  expect(limit.value).toBe('12');
});

test('a field skipped while typed in shows the saved value when it is left, unless it was changed', () => {
  const root = document.createElement('div');
  root.innerHTML = '<input type="text" data-kn-key="b">';
  const b = must(root.querySelector('input'));
  document.body.appendChild(root);
  b.focus();
  b.value = 'old';
  knShowConfigValues(root, { b: 'saved' }, b);
  expect(b.value).toBe('old');
  b.blur();
  expect(b.value).toBe('saved');
  b.focus();
  knShowConfigValues(root, { b: 'stale' }, b);
  knShowConfigValues(root, { b: 'newer' }, null);
  b.value = 'typed';
  b.blur();
  expect(b.value).toBe('typed');
});

test('CBM\'s settings are put into the controls, all but the field being typed in', () => {
  const root = document.createElement('div');
  root.innerHTML = '<input type="checkbox" data-kn-key="a"><input type="text" data-kn-key="ui_port"><input type="text" data-kn-key="b"><select data-kn-key="c"><option value="x">x</option></select>';
  const inputs = [...root.querySelectorAll('input')];
  const [a, port, b] = [nth(inputs, 0), nth(inputs, 1), nth(inputs, 2)];
  b.value = 'typed';
  knShowConfigValues(root, { a: 'true', c: 'x' }, b);
  expect(a.checked).toBe(true);
  expect(port.value).toBe('9749');
  expect(b.value).toBe('typed');
  knShowConfigValues(root, { ui_port: '1', b: 'z' }, null);
  expect(port.value).toBe('1');
  expect(b.value).toBe('z');
  expect(a.checked).toBe(false);
  const select = must(root.querySelector<HTMLSelectElement>('select'));
  knShowConfigValues(root, {}, select);
  expect(select.value).toBe('');
});

function follower() {
  const hold: { cb: (event: { reason?: string }) => Promise<void> | void } = { cb: () => {} };
  return { hold, follow: (cb: (event: { reason?: string }) => Promise<void> | void) => { hold.cb = cb; } };
}

test('changes made elsewhere: the settings are read again and shown, a program changed redraws the section', async () => {
  const on = follower();
  const store = new KnowledgeStore();
  const { container } = render(<KnowledgeSection store={store} />);
  await drawn(store, { follow: on.follow });
  api.getKnowledgeConfig?.mockResolvedValue({ values: { auto_watch: 'false', ui_port: '1234' }, keys: { auto_watch: 'bool', ui_port: 'number' } });
  await act(async () => { await on.hold.cb({ reason: 'config' }); });
  expect(container.querySelector<HTMLInputElement>('#sv-kn-auto_watch')?.checked).toBe(false);
  expect(api.getKnowledgeBinary).toHaveBeenCalledTimes(1);

  await act(async () => { await on.hold.cb({ reason: 'binary' }); await flushAll(); });
  expect(api.getKnowledgeBinary).toHaveBeenCalledTimes(2);
  await act(async () => { await on.hold.cb({ reason: 'latest' }); await flushAll(); });
  expect(api.getKnowledgeBinary).toHaveBeenCalledTimes(3);
  await act(async () => { await on.hold.cb({}); });
  await act(async () => { await on.hold.cb({ reason: 'other' }); });
  expect(api.getKnowledgeBinary).toHaveBeenCalledTimes(3);
  await act(async () => { await on.hold.cb(unchecked(undefined)); });
});

test('a config change that cannot be read, or arrives when there are no settings, leaves the controls as they are', async () => {
  const on = follower();
  const store = new KnowledgeStore();
  const { container } = render(<KnowledgeSection store={store} />);
  await drawn(store, { follow: on.follow });
  api.getKnowledgeConfig?.mockRejectedValue(new Error('no'));
  await act(async () => { await on.hold.cb({ reason: 'config' }); });
  api.getKnowledgeConfig?.mockResolvedValue({ error: 'bad', values: {}, keys: {} });
  await act(async () => { await on.hold.cb({ reason: 'config' }); });
  api.getKnowledgeConfig?.mockResolvedValue(null);
  await act(async () => { await on.hold.cb({ reason: 'config' }); });
  expect(container.querySelector<HTMLInputElement>('#sv-kn-auto_watch')?.checked).toBe(true);

  binary({ minimum: '1' });
  await drawn(store, { follow: on.follow });
  await act(async () => { await on.hold.cb({ reason: 'config' }); });
  expect(api.getKnowledgeConfig).toHaveBeenCalledTimes(4);
});

test('a change that arrives after the section was drawn again is ignored; one that arrives while a field is typed in waits for the field to be left', async () => {
  const on = follower();
  const store = new KnowledgeStore();
  const { container } = render(<KnowledgeSection store={store} />);
  await drawn(store, { follow: on.follow });
  const stale = on.hold.cb;
  await drawn(store, { follow: on.follow });
  const before = binaryCalls().length;
  await act(async () => { await stale({ reason: 'binary' }); await stale({ reason: 'config' }); });
  expect(binaryCalls()).toHaveLength(before);

  const port = must(container.querySelector<HTMLInputElement>('[data-kn-key="ui_port"]'));
  port.focus();
  await act(async () => { await on.hold.cb({ reason: 'binary' }); });
  expect(binaryCalls()).toHaveLength(before);
  await act(async () => { port.blur(); await flushAll(); });
  expect(binaryCalls()).toHaveLength(before + 1);

  const again = must(container.querySelector<HTMLInputElement>('[data-kn-key="ui_port"]'));
  again.focus();
  await act(async () => { await on.hold.cb({ reason: 'latest' }); });
  await drawn(store, { follow: on.follow });
  const callsBefore = binaryCalls().length;
  act(() => { again.dispatchEvent(new Event('blur')); });
  await act(async () => { await flushAll(); });
  expect(binaryCalls()).toHaveLength(callsBefore);
});

test('the buttons: Choose… draws again unless it was cancelled, Use the default clears the choice', async () => {
  binary({ found: { version: '1', source: 'settings', ok: true, path: '/mine' }, minimum: '0.1' });
  api.knowledgePickBinary = vi.fn().mockResolvedValue({ canceled: true });
  api.setKnowledgeGlobal = vi.fn().mockResolvedValue({});
  const store = new KnowledgeStore();
  render(<KnowledgeSection store={store} />);
  await drawn(store);
  const calls = () => binaryCalls().length;
  const before = calls();
  fireEvent.click(screen.getByText('Choose…'));
  await act(async () => { await flushAll(); });
  expect(calls()).toBe(before);
  api.knowledgePickBinary.mockResolvedValue(null);
  fireEvent.click(screen.getByText('Choose…'));
  await act(async () => { await flushAll(); });
  expect(calls()).toBe(before + 1);
  fireEvent.click(screen.getByText('Use the default'));
  await act(async () => { await flushAll(); });
  expect(api.setKnowledgeGlobal).toHaveBeenCalledWith({ binaryPath: '' });
  expect(calls()).toBe(before + 2);
});

test('Download says it is downloading, shows why it failed and enables the button again, or draws the section again', async () => {
  binary({ minimum: '0.5.0', pinned: '0.6.0', installDir: '/opt', canDownload: true });
  api.knowledgeDownloadBinary = vi.fn().mockResolvedValueOnce({ error: 'Offline.' }).mockResolvedValueOnce({});
  const store = new KnowledgeStore();
  const { container } = render(<KnowledgeSection store={store} />);
  await drawn(store);
  const button = must(container.querySelector<HTMLButtonElement>('[data-kn-act="download"]'));
  fireEvent.click(button);
  expect(button.disabled).toBe(true);
  await act(async () => { await flushAll(); });
  expect(container.querySelector('[data-kn-saved]')?.textContent).toBe('Offline.');
  expect(button.disabled).toBe(false);
  const before = binaryCalls().length;
  fireEvent.click(button);
  await act(async () => { await flushAll(); });
  expect(binaryCalls()).toHaveLength(before + 1);
});

test('Set up… installs CBM into the agents and says so', async () => {
  const store = new KnowledgeStore();
  const { container } = render(<KnowledgeSection store={store} />);
  await drawn(store);
  fireEvent.click(screen.getByText('Set up…'));
  await act(async () => { await flushAll(); });
  expect(stubs.knInstallAgents).toHaveBeenCalledTimes(1);
  expect(container.querySelector('[data-kn-saved]')?.textContent).toContain('is set up for your agents');
});
