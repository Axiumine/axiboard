// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Switcher of the Files tab (switcher.tsx): Ctrl+Tab over the open files, the ones used last first.
import { act } from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';

const h = vi.hoisted(() => ({ editors: new Map<string, unknown>(), viewer: null as HTMLElement | null, selected: null as { id: string } | null }));
vi.mock('./files-tab', () => ({ projectEditors: h.editors }));
vi.mock('../project-page/shell-state', () => ({ projectViewerEl: () => h.viewer }));
vi.mock('../projects/helpers-island', () => ({ projectHelpers: () => ({ selectedProject: () => h.selected }) }));
vi.mock('../viewer/editor-tabs', () => ({ editorFileName: (path: string) => path.slice(path.lastIndexOf('/') + 1) }));

import { must } from '../../../../testing/dom-query';
import { nth } from '../../../../testing/nth';
import { closeSwitcher, onSwitcherKeydown, onSwitcherKeyup } from './switcher';

const tab = (path: string, used: number, rel?: string) => ({ path, used, data: rel ? { rel } : {} });
const a = tab('/p/a.ts', 3, 'src/a.ts');
const b = tab('/p/b.ts', 2);
const c = tab('/p/c.ts', 1);
const select = vi.fn(() => Promise.resolve());
const focus = vi.fn();
let body: HTMLElement;

const down = (key: string, over: KeyboardEventInit = {}, target: EventTarget = document.body): KeyboardEvent => {
  const event = new KeyboardEvent('keydown', { key, ctrlKey: true, bubbles: true, cancelable: true, ...over });
  target.addEventListener(
    'keydown',
    () => {
      act(() => {
        onSwitcherKeydown(event);
      });
    },
    { once: true },
  );
  target.dispatchEvent(event);
  return event;
};
const up = (key = 'Control'): void => {
  act(() => {
    onSwitcherKeyup(new KeyboardEvent('keyup', { key }));
  });
};
const rows = () => [...document.querySelectorAll('.quick-open-overlay [role="option"]')];
const chosen = (): string | null | undefined => document.querySelector('.quick-open-overlay .selected')?.getAttribute('title');

beforeEach(() => {
  Element.prototype.scrollIntoView = vi.fn();
  h.viewer = document.createElement('div');
  h.viewer.innerHTML = '<div class="ws-body--files"><input></div><textarea></textarea>';
  document.body.append(h.viewer);
  body = must(h.viewer.querySelector<HTMLElement>('.ws-body--files'));
  Object.defineProperty(body, 'offsetParent', { get: () => document.body, configurable: true });
  h.selected = { id: 'p1' };
  h.editors.set('p1', { tabs: { tabs: [c, a, b], active: a, select }, panel: { editorView: { focus } } });
});
afterEach(() => {
  act(() => {
    closeSwitcher();
  });
  h.editors.clear();
  document.body.replaceChildren();
  vi.clearAllMocks();
});

test('Ctrl+Tab lists the files used last first, on the one before this; letting Ctrl go opens it', async () => {
  expect(down('Tab').defaultPrevented).toBe(true);
  expect(rows().map((row) => row.textContent)).toEqual(['a.tssrc/a.ts', 'b.ts/p/b.ts', 'c.ts/p/c.ts']);
  expect(chosen()).toBe('/p/b.ts');
  up('Shift');
  expect(rows()).toHaveLength(3);
  up();
  expect(select).toHaveBeenCalledWith(b);
  await Promise.resolve();
  expect(focus).toHaveBeenCalled();
  expect(rows()).toEqual([]);
  up();
  expect(select).toHaveBeenCalledTimes(1);
});

test('Tab, Shift+Tab and the arrows go round; another key is left alone; Enter opens', () => {
  down('Tab', { shiftKey: true }, must(body.querySelector('input')));
  expect(chosen()).toBe('/p/c.ts');
  down('Tab');
  expect(chosen()).toBe('/p/a.ts');
  down('Tab', { shiftKey: true });
  down('ArrowUp');
  expect(chosen()).toBe('/p/b.ts');
  down('ArrowDown');
  expect(chosen()).toBe('/p/c.ts');
  expect(down('x').defaultPrevented).toBe(false);
  down('Enter');
  expect(select).toHaveBeenCalledWith(c);
});

test('Escape, the window losing the focus and the file already shown open nothing; a click opens its file', () => {
  down('Tab');
  down('Escape');
  down('Tab');
  act(() => {
    closeSwitcher();
  });
  down('Tab');
  down('ArrowUp');
  up();
  expect(select).not.toHaveBeenCalled();
  down('Tab');
  act(() => {
    nth(rows(), 2).dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true }));
  });
  expect(select).toHaveBeenCalledWith(c);
});

test('it is not for other keys, one file, another place than the Files tab, or a tab off screen', () => {
  const refused = (over: KeyboardEventInit = {}, target?: EventTarget): void => {
    expect(down('Tab', over, target).defaultPrevented).toBe(false);
  };
  refused({ ctrlKey: false });
  refused({ metaKey: true });
  refused({ altKey: true });
  refused({}, must(document.querySelector('textarea')));
  h.editors.set('p1', { tabs: { tabs: [a], active: a, select }, panel: null });
  refused();
  h.editors.clear();
  refused();
  h.selected = null;
  refused();
  h.selected = { id: 'p1' };
  Object.defineProperty(body, 'offsetParent', { get: () => null, configurable: true });
  refused();
  h.viewer = null;
  refused();
});
