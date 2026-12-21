// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A menu opened from the keyboard is chosen in with it (menu-keys.ts).
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { closeContextMenu, openContextMenu, showContextMenu } from './context-menu';
import { chooseWithKeys } from './menu-keys';
import { byId, first } from '../../../testing/must';
import { callsOf } from '../../../testing/must';

const chosen = vi.fn();
const item = (label: string, over = {}) => ({ label, onClick: () => { chosen(label); }, ...over });
const focused = () => document.activeElement?.querySelector('.ctx-label')?.textContent ?? document.activeElement?.id;
const before = () => byId('before');
const heard = vi.fn();
const press = (key: string) => {
  const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true });
  (document.activeElement ?? document.body).dispatchEvent(event);
  return event.defaultPrevented;
};

beforeEach(() => {
  vi.clearAllMocks();
  document.body.innerHTML = '<button id="before"></button>';
  before().focus();
  document.addEventListener('keydown', heard);
  showContextMenu([
    { head: 'New' }, item('One'), item('Off', { disabled: true }), item('Two'), { sep: true },
    { label: 'In a track', submenu: [item('A'), item('B')] },
  ], { x: 0, y: 0 });
  chooseWithKeys(openContextMenu, closeContextMenu);
});
afterEach(() => {
  closeContextMenu();
  press('Tab');
  document.removeEventListener('keydown', heard);
});

test('the arrows go through the rows that can be chosen, around the ends', () => {
  expect(focused()).toBe('One');
  expect(press('ArrowDown')).toBe(true);
  expect(focused()).toBe('Two');
  press('ArrowDown');
  expect(focused()).toBe('In a track');
  press('ArrowDown');
  expect(focused()).toBe('One');
  press('ArrowUp');
  expect(focused()).toBe('In a track');
  press('ArrowUp');
  expect(focused()).toBe('Two');
  press('Home');
  expect(focused()).toBe('One');
  press('End');
  expect(focused()).toBe('In a track');
  expect(heard).not.toHaveBeenCalled();
});

test('Enter chooses the row and the keys are the page\'s again', () => {
  press('ArrowDown');
  press('Enter');
  expect(callsOf(chosen)).toEqual([['Two']]);
  expect(openContextMenu()).toBeNull();
  expect(press('ArrowDown')).toBe(false);
  expect(heard).toHaveBeenCalledTimes(1);
});

test('a submenu opens to the right and closes to the left', () => {
  press('ArrowRight');
  expect(focused()).toBe('One');
  press('End');
  press('ArrowRight');
  expect(focused()).toBe('A');
  press('ArrowLeft');
  expect(focused()).toBe('In a track');
  expect(document.querySelector('.ctx-submenu')).toBeNull();
  press('ArrowLeft');
  expect(focused()).toBe('In a track');
  press('Enter');
  press('ArrowDown');
  press('Enter');
  expect(callsOf(chosen)).toEqual([['B']]);
});

test('Escape closes it and gives the focus back', () => {
  press('Escape');
  expect(openContextMenu()).toBeNull();
  expect(focused()).toBe('before');
  expect(chosen).not.toHaveBeenCalled();
});

test('closed with the mouse, it takes no more keys; other keys are left alone', () => {
  expect(press('a')).toBe(false);
  closeContextMenu();
  expect(press('Enter')).toBe(false);
  expect(chosen).not.toHaveBeenCalled();
});

test('a row that is there for its submenu alone stays chosen while that is open', () => {
  press('End');
  press('Enter');
  expect(focused()).toBe('A');
  first(document, '.ctx-item.open').focus();
  press('Enter');
  expect(focused()).toBe('In a track');
  expect(document.querySelectorAll('.ctx-submenu')).toHaveLength(1);
});

test('a menu with no row to choose takes the keys and does nothing', () => {
  before().focus();
  showContextMenu([item('Off', { disabled: true })], { x: 0, y: 0 });
  chooseWithKeys(openContextMenu, closeContextMenu);
  expect(press('ArrowDown')).toBe(true);
  expect(focused()).toBe('before');
});

test('with no menu there is nothing to choose in', () => {
  closeContextMenu();
  before().focus();
  chooseWithKeys(openContextMenu, closeContextMenu);
  expect(press('ArrowDown')).toBe(false);
});
