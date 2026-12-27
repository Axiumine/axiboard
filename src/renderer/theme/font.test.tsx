// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The app fonts when the window fails them: storage that cannot be read, an event that cannot be told, and a font file
// that arrives after the text that asks for it.
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { installFont } from './font';
import type { ThemeWindow } from './types';

const win = window as ThemeWindow;
const root = document.documentElement;

beforeEach(() => {
  win.localStorage.clear();
  root.removeAttribute('style');
  root.removeAttribute('data-ui-font');
  root.removeAttribute('data-code-font');
});
afterEach(() => {
  vi.restoreAllMocks();
  Reflect.deleteProperty(document, 'fonts');
  win.localStorage.clear();
  delete win.AppFont;
});

test('a storage that cannot be read leaves the default, and the saved font is still painted', () => {
  win.localStorage.setItem('axiboard.uiFont', 'vscode');
  vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
    throw new Error('denied');
  });
  const api = installFont(win);
  expect(api.current('uiFont')).toBe('default');
  expect(root.hasAttribute('data-ui-font')).toBe(false);
  api.sync({ uiFont: 'inter' });
  expect(api.current('uiFont')).toBe('inter');
  expect(root.getAttribute('data-ui-font')).toBe('inter');
});

test('a change that cannot be told is warned about, and the font is painted all the same', () => {
  const api = installFont(win);
  const failure = new Error('no events');
  vi.spyOn(window, 'dispatchEvent').mockImplementation(() => {
    throw failure;
  });
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
  expect(api.apply('codeFont', 'firaCode')).toBe('firaCode');
  expect(root.getAttribute('data-code-font')).toBe('firaCode');
  expect(warn).toHaveBeenCalledWith('[app-font]', failure);
});

test('a font file that finishes loading is told to what measures text', () => {
  const fonts = new EventTarget();
  Object.defineProperty(document, 'fonts', { configurable: true, value: fonts });
  installFont(win);
  const heard = vi.fn();
  win.addEventListener('app-font-changed', heard);
  fonts.dispatchEvent(new Event('loadingdone'));
  expect(heard).toHaveBeenCalledTimes(1);
  win.removeEventListener('app-font-changed', heard);
});
