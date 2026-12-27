// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { JSDOM } from 'jsdom';
import { createRoot } from 'test-renderer';

import type { Items } from '@axiboard/shared/overview/edit';
import type { EditKeys } from '../computer';
import { isUnderDialog, useEditKeys, useStillPage } from '../computer.web';

// The page of a computer, with the editor in it: two widgets, the first with a button, and a field.
const PAGE = `<main><button id="outside">Tab</button><section id="overview-editor"><button id="done">Done</button>
  <div id="overview-widget-plan" role="group" tabindex="0"><button id="remove">Remove</button></div>
  <div id="overview-widget-phases" role="group" tabindex="0"></div><input id="search"></section></main>`;

const ITEMS: Items = [
  { id: 'plan', x: 0, y: 0, w: 4, h: 3 },
  { id: 'phases', x: 4, y: 0, w: 4, h: 3 },
];
const GLOBALS = ['document', 'Element', 'addEventListener', 'removeEventListener'] as const;

let before: [string, PropertyDescriptor | undefined][];
let dom: JSDOM;
let root: ReturnType<typeof createRoot>;
let keys: jest.Mocked<Omit<EditKeys, 'items'>>;

function Editor({ isOn = true, items = ITEMS, isHeld = false }: { isOn?: boolean; items?: Items; isHeld?: boolean }) {
  useEditKeys(isOn, { items, ...keys });
  useStillPage(isHeld);
  return null;
}
const show = (props: Parameters<typeof Editor>[0] = {}) =>
  act(async () => {
    root.render(<Editor {...props} />);
  });
const at = (id: string) => dom.window.document.getElementById(id) as HTMLElement;

/** Presses a key; whether the page took it for itself. */
function press(id: string | null, key: string, more: KeyboardEventInit = {}): boolean {
  const event = new dom.window.KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...more });
  (id === null ? dom.window.document.body : at(id)).dispatchEvent(event);
  return event.defaultPrevented;
}

beforeEach(async () => {
  dom = new JSDOM(PAGE);
  before = GLOBALS.map((name) => [name, Object.getOwnPropertyDescriptor(globalThis, name)]);
  for (const name of GLOBALS) {
    const value: unknown = dom.window[name];
    Object.defineProperty(globalThis, name, { configurable: true, writable: true, value: name.endsWith('Listener') ? (value as () => void).bind(dom.window) : value });
  }
  keys = { onArrow: jest.fn(), onRemove: jest.fn(), onPick: jest.fn(), onUndo: jest.fn(), onRedo: jest.fn() } as typeof keys;
  root = createRoot();
  await show();
});

afterEach(async () => {
  await act(async () => {
    root.unmount();
  });
  for (const [name, descriptor] of before) {
    if (descriptor) Object.defineProperty(globalThis, name, descriptor);
    else delete (globalThis as Record<string, unknown>)[name];
  }
  dom.window.close();
});

const calls = () => Object.values(keys).reduce((sum, key) => sum + key.mock.calls.length, 0);

describe('the keys of the editor on a computer', () => {
  it('move, resize, remove and open the widget they are on', () => {
    expect(press('overview-widget-phases', 'ArrowLeft')).toBe(true);
    expect(press('overview-widget-phases', 'ArrowDown', { shiftKey: true })).toBe(true);
    // On a button of the widget they are of the widget too.
    expect(press('remove', 'ArrowUp')).toBe(true);
    expect(keys.onArrow.mock.calls).toEqual([
      ['phases', 'left', false],
      ['phases', 'down', true],
      ['plan', 'up', false],
    ]);
    press('overview-widget-phases', 'Delete');
    press('overview-widget-phases', 'Backspace');
    expect(keys.onRemove.mock.calls).toEqual([['phases'], ['phases']]);
    expect(press('overview-widget-phases', 'Enter')).toBe(true);
    // The button does its own.
    expect(press('remove', 'Enter')).toBe(false);
    expect(keys.onPick.mock.calls).toEqual([['phases']]);
  });

  it('undo and redo anywhere in the editor, as the system writes them', () => {
    press('done', 'z', { metaKey: true });
    press(null, 'z', { ctrlKey: true });
    expect(keys.onUndo).toHaveBeenCalledTimes(2);
    press('done', 'Z', { metaKey: true, shiftKey: true });
    press('done', 'y', { ctrlKey: true });
    expect(keys.onRedo).toHaveBeenCalledTimes(2);
    expect(press('done', 'y', { metaKey: true })).toBe(false);
    expect(press('done', 's', { metaKey: true })).toBe(false);
  });

  it('do nothing outside of it, in a field, with Alt, or when another took them', () => {
    for (const [id, key, more] of [
      ['outside', 'z', { metaKey: true }],
      ['search', 'Backspace', {}],
      ['search', 'z', { metaKey: true }],
      ['overview-widget-phases', 'ArrowLeft', { altKey: true }],
      ['done', 'ArrowLeft', {}],
      ['overview-widget-phases', 'a', {}],
    ] as const)
      expect(press(id, key, more)).toBe(false);
    at('overview-widget-phases').addEventListener('keydown', (event) => event.preventDefault());
    press('overview-widget-phases', 'Delete');
    expect(calls()).toBe(0);
  });

  it('do nothing under a dialog, while a widget is held, and once the editor is not in view', async () => {
    const dialog = dom.window.document.createElement('div');
    dialog.setAttribute('role', 'alertdialog');
    dom.window.document.body.append(dialog);
    expect(isUnderDialog()).toBe(true);
    press('overview-widget-phases', 'Delete');
    dialog.remove();
    expect(isUnderDialog()).toBe(false);
    await show({ isHeld: true });
    press('overview-widget-phases', 'Delete');
    await show({ isOn: false });
    press('overview-widget-phases', 'Delete');
    expect(calls()).toBe(0);
    await show();
    press('overview-widget-phases', 'Delete');
    expect(calls()).toBe(1);
  });
});

describe('the focus in the editor on a computer', () => {
  /** The card is drawn again elsewhere in the page. */
  const redraw = (id: string) => {
    const old = at(id);
    const card = old.cloneNode(true);
    old.remove();
    at('overview-editor').append(card);
  };

  it('stays on a widget that goes elsewhere in the page', async () => {
    at('overview-widget-phases').focus();
    redraw('overview-widget-phases');
    await show({ items: [...ITEMS].reverse() });
    expect(dom.window.document.activeElement).toBe(at('overview-widget-phases'));
  });

  it('goes to the widget beside one that is removed, on the first thing there that takes it', async () => {
    at('overview-widget-phases').focus();
    at('overview-widget-phases').remove();
    at('overview-widget-plan').removeAttribute('tabindex');
    await show({ items: ITEMS.slice(0, 1) });
    expect(dom.window.document.activeElement).toBe(at('remove'));
    at('overview-widget-plan').remove();
    await show({ items: [] });
    expect(dom.window.document.activeElement).toBe(dom.window.document.body);
  });

  it('stays where the user put it', async () => {
    at('overview-widget-phases').focus();
    at('done').focus();
    at('overview-widget-phases').remove();
    await show({ items: ITEMS.slice(0, 1) });
    expect(dom.window.document.activeElement).toBe(at('done'));
  });
});

it('keeps the page still under a finger only while it holds a widget', async () => {
  const isHeldBack = () => {
    const event = new dom.window.Event('touchmove', { bubbles: true, cancelable: true });
    at('done').dispatchEvent(event);
    return event.defaultPrevented;
  };
  expect(isHeldBack()).toBe(false);
  await show({ isHeld: true });
  expect(isHeldBack()).toBe(true);
  await show({ isHeld: false });
  expect(isHeldBack()).toBe(false);
});
