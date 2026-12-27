// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the saved settings do to the accent colour and the fonts at start (AccentColor.sync, AppFont.sync): a setting that
// differs from the copy in localStorage wins and is painted; one that is the same, or none, changes nothing.
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { installAccent } from './accent';
import { installFont } from './font';
import type { ThemeWindow } from './types';

const win = window as ThemeWindow;

beforeEach(() => {
  win.localStorage.clear();
  document.documentElement.removeAttribute('style');
  document.documentElement.removeAttribute('data-ui-font');
  document.documentElement.removeAttribute('data-code-font');
  delete win.AppTheme;
});
afterEach(() => {
  win.localStorage.clear();
  delete win.AccentColor;
  delete win.AppFont;
});

describe('AccentColor.sync', () => {
  const accent = () => installAccent(win);
  const painted = () => document.documentElement.style.getPropertyValue('--accent');

  test('the saved colour wins over the copy, and the copy is made', () => {
    win.localStorage.setItem('axiboard.accentColor', '#5b9dff');
    const api = accent();
    expect(painted()).toBe('#5b9dff');
    expect(api.sync({ accentColor: '#E8B23A' })).toBe('#e8b23a');
    expect(painted()).toBe('#e8b23a');
    expect(win.localStorage.getItem('axiboard.accentColor')).toBe('#e8b23a');
  });

  test('the same colour as the copy changes nothing', () => {
    win.localStorage.setItem('axiboard.accentColor', '#5b9dff');
    const api = accent();
    win.localStorage.setItem('axiboard.accentColor', '#5b9dff');
    expect(api.sync({ accentColor: '#5b9dff' })).toBe('#5b9dff');
    expect(api.chosen()).toBe('#5b9dff');
  });

  test('no settings, or none for the accent, is the default, which clears a copy', () => {
    win.localStorage.setItem('axiboard.accentColor', '#5b9dff');
    const api = accent();
    expect(api.sync(null)).toBe(api.DEFAULT);
    expect(painted()).toBe('');
    expect(win.localStorage.getItem('axiboard.accentColor')).toBeNull();
    expect(api.sync(undefined)).toBe(api.DEFAULT);
    expect(api.sync({})).toBe(api.DEFAULT);
  });

  test('a page whose storage cannot be read keeps the default, and a colour still paints', () => {
    const read = vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('denied');
    });
    const api = accent();
    expect(api.current()).toBe(api.DEFAULT);
    expect(api.apply('#2fc4b2')).toBe('#2fc4b2');
    expect(painted()).toBe('#2fc4b2');
    expect(api.sync({ accentColor: '#2fc4b2' })).toBe('#2fc4b2');
    read.mockRestore();
  });

  test('refresh paints the choice again, and the presets are listed', () => {
    const api = accent();
    api.apply('#2fc4b2');
    expect(api.refresh()).toBe('#2fc4b2');
    expect(api.PRESETS.map((preset) => preset.color)).toContain('#2fc4b2');
  });
});

describe('AppFont.sync', () => {
  const font = () => installFont(win);

  test('the saved fonts win over the copies, each on its own', () => {
    win.localStorage.setItem('axiboard.uiFont', 'vscode');
    const api = font();
    expect(api.current('uiFont')).toBe('vscode');
    api.sync({ uiFont: 'inter', codeFont: 'firaCode' });
    expect(api.current('uiFont')).toBe('inter');
    expect(api.current('codeFont')).toBe('firaCode');
    expect(document.documentElement.getAttribute('data-code-font')).toBe('firaCode');
    expect(win.localStorage.getItem('axiboard.codeFont')).toBe('firaCode');
  });

  test('a font that is the copy already changes nothing', () => {
    win.localStorage.setItem('axiboard.codeFont', 'firaCode');
    const api = font();
    api.sync({ codeFont: 'firaCode' });
    expect(api.current('codeFont')).toBe('firaCode');
  });

  test('no settings, or a font that is not one of the choices, is the default', () => {
    win.localStorage.setItem('axiboard.uiFont', 'vscode');
    const api = font();
    api.sync(null);
    expect(api.current('uiFont')).toBe(api.DEFAULT);
    expect(win.localStorage.getItem('axiboard.uiFont')).toBeNull();
    api.sync({ uiFont: 'comic-sans' });
    expect(api.current('uiFont')).toBe(api.DEFAULT);
  });

  test('the choices of a setting start with the default', () => {
    const api = font();
    expect(api.choices('uiFont')).toEqual([api.DEFAULT, 'inter', 'vscode']);
    expect(api.choices('codeFont')[0]).toBe(api.DEFAULT);
  });
});
