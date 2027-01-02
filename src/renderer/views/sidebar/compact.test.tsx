// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The compact sidebar: its column, and the lists that open over the page under the mouse, on a click and from a shortcut.
import { act } from 'react';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { app } from '../../app/shell/state';
import { listTab, peekTab } from '../../app/shell/list-in-sight';
import { setProjectWindowInfo, setSessionWindowInfo } from '../../app/shell/window-mode';
import { must } from '../../../../testing/must';
import { unchecked } from '../../../../testing/stand-in';
import { closeListOver, compactAgain, isCompact, listOver, openListOver, pressedInColumn, setCompact, wireCompactSidebar } from './compact';

const doubles = vi.hoisted(() => {
  const drawn = { tab: '' };
  const showListOf = vi.fn((tab: string) => {
    drawn.tab = tab;
  });
  return { drawn, showListOf, clearTabSearch: vi.fn<() => void>(), lightTabs: vi.fn<() => void>(), hidePreview: vi.fn<() => void>(), picked: vi.fn<(tab: string) => void>() };
});
vi.mock('../../app/shell/sidebar-areas', () => ({
  clearTabSearch: doubles.clearTabSearch,
  drawnTab: () => doubles.drawn.tab,
  lightTabs: doubles.lightTabs,
  sameList: (one: string, other: string) => one === other,
  showListOf: doubles.showListOf,
}));
vi.mock('../projects/helpers-island', () => ({ projectHelpers: () => ({ hideSessionHoverPreview: doubles.hidePreview }) }));

const PAGE = `
<div id="sidebar">
  <div id="sidebar-tabs">
    <div class="sidebar-lists">
      <button class="sidebar-tab active" data-tab="projects" data-tip="Projects"></button>
      <button class="sidebar-tab" data-tab="agents" data-tip="Agents"></button>
      <button class="sidebar-tab" data-tab="memory" data-tip="Files"></button>
      <button class="sidebar-tab" data-unnamed></button>
    </div>
    <button class="sidebar-tab" data-tab="stats" data-tip="Stats"></button>
    <button id="sidebar-collapse-btn"></button>
  </div>
  <button id="sidebar-expand-btn"></button>
  <div id="sidebar-header"><div class="list-seg"><button class="sidebar-tab" data-tab="plans">Plans</button></div></div>
  <div id="list">
    <div class="session-item"><span class="name">A session</span><button class="act">Act</button></div>
    <div class="proj-row"><span class="project">Shop</span></div>
    <button class="need-words">Answer</button>
    <button id="session-map-btn">Map</button>
    <p class="words">Words</p>
  </div>
</div>
<div id="page"><input /><iframe tabindex="0"></iframe><svg tabindex="0"></svg><p class="text">Page</p></div>`;

const el = (selector: string): HTMLElement => must(document.querySelector<HTMLElement>(selector));
const sidebar = (): HTMLElement => el('#sidebar');
const button = (tab: string): HTMLElement => el(`.sidebar-tab[data-tab="${tab}"]`);
const head = (): HTMLElement | null => document.querySelector('#sidebar-list-head');
const openTab = (): string | null => listOver.get()?.tab ?? null;
const run = (what: () => unknown): void => {
  act(() => {
    what();
  });
};
const wait = (ms: number): void => run(() => vi.advanceTimersByTime(ms));

/** The mouse comes over `target`, at a place of its own unless one is given. */
let place = 0;
function over(target: Node, { at = ++place, pointerType = 'mouse' } = {}): void {
  const event = new MouseEvent('pointerover', { bubbles: true, clientX: at, clientY: at });
  Object.defineProperty(event, 'pointerType', { value: pointerType });
  run(() => target.dispatchEvent(event));
}
const leave = (): void => run(() => sidebar().dispatchEvent(new MouseEvent('pointerleave')));
const press = (target: Node): void => run(() => target.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true })));
const click = (target: Node, keys: MouseEventInit = {}): void => run(() => target.dispatchEvent(new MouseEvent('click', { bubbles: true, ...keys })));
const escape = (): KeyboardEvent => {
  const event = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true });
  run(() => document.dispatchEvent(event));
  return event;
};
/** A click of the user, which a test cannot make up: the browser alone says so. */
const byUser = unchecked<Event>({ isTrusted: true });

function start(): void {
  document.body.replaceChildren(...new DOMParser().parseFromString(PAGE, 'text/html').body.childNodes);
  run(() => wireCompactSidebar({ picked: doubles.picked }));
}
function startCompact(): void {
  start();
  run(() => setCompact(true, { remember: false }));
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.clearAllMocks();
  localStorage.clear();
  doubles.drawn.tab = '';
  app.activeTab = 'projects';
  app.projectsChangedWhileAway = false;
});
afterEach(() => {
  if (document.querySelector('#sidebar')) leave();
  run(closeListOver);
  peekTab(null);
  setProjectWindowInfo(null);
  setSessionWindowInfo(null);
  vi.restoreAllMocks();
  vi.useRealTimers();
  document.body.innerHTML = '';
});

describe('the column', () => {
  test('is made by its button and kept for the next start, and the other button brings the whole sidebar back', () => {
    start();
    const resized = vi.fn<() => void>();
    window.addEventListener('resize', resized);
    click(el('#sidebar-collapse-btn'));
    expect([isCompact(), localStorage.getItem('sidebarCompact'), button('agents').getAttribute('aria-expanded')]).toEqual([true, '1', 'false']);
    wait(20);
    expect(resized).toHaveBeenCalled();
    click(el('#sidebar-expand-btn'));
    expect([isCompact(), localStorage.getItem('sidebarCompact'), button('agents').hasAttribute('aria-expanded')]).toEqual([false, null, false]);
    window.removeEventListener('resize', resized);
  });

  test('is there again at the next start, unless the storage refuses, which never stops the button', () => {
    localStorage.setItem('sidebarCompact', '1');
    start();
    expect(isCompact()).toBe(true);
    run(() => setCompact(false, { remember: false }));
    const refused = () => {
      throw new Error('refused');
    };
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(refused);
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(refused);
    run(compactAgain);
    expect(isCompact()).toBe(false);
    run(() => setCompact(true));
    expect(isCompact()).toBe(true);
  });

  test('is no column in a page with no sidebar', () => {
    document.body.innerHTML = '';
    expect(isCompact()).toBe(false);
  });

  test('brings back the list of the tab in use in place of one that was looked at', () => {
    startCompact();
    doubles.drawn.tab = 'agents';
    run(() => setCompact(false));
    expect(doubles.showListOf).toHaveBeenLastCalledWith('projects');
  });

  test.each([
    ['a project', () => setProjectWindowInfo({})],
    ['a session', () => setSessionWindowInfo({ sessionId: 's' })],
  ])('opens no list in the window of %s, which has no sidebar', (_name, be) => {
    be();
    startCompact();
    over(button('agents'));
    wait(1000);
    expect(openTab()).toBeNull();
  });
});

describe('under the mouse', () => {
  test('a list opens after a moment, the next one sooner, and the page stays on its tab', () => {
    startCompact();
    over(button('agents'));
    wait(159);
    expect(openTab()).toBeNull();
    wait(1);
    expect(listOver.get()).toEqual({ tab: 'agents', name: 'Agents', isPinned: false });
    expect([head()?.textContent, sidebar().classList.contains('peeking'), listTab(), app.activeTab]).toEqual(['Agents', true, 'agents', 'projects']);
    expect(button('agents').getAttribute('aria-expanded')).toBe('true');
    over(button('agents'));
    wait(1000);
    expect(doubles.showListOf).toHaveBeenCalledOnce();
    over(button('memory'));
    wait(60);
    expect(openTab()).toBe('memory');
  });

  test('a touch, the whole sidebar and a mouse that did not move open nothing', () => {
    startCompact();
    over(button('agents'), { pointerType: 'touch' });
    run(() => sidebar().dispatchEvent(new MouseEvent('pointermove', { clientX: 500, clientY: 500 })));
    over(button('agents'), { at: 500 });
    wait(1000);
    run(() => setCompact(false, { remember: false }));
    over(button('agents'));
    wait(1000);
    expect(openTab()).toBeNull();
  });

  test('the list closes a while after the mouse left it, and not while a menu opened from it is there', () => {
    startCompact();
    over(button('agents'));
    wait(160);
    const menu = document.body.appendChild(document.createElement('div'));
    menu.className = 'ctx-menu';
    menu.getClientRects = () => unchecked<DOMRectList>({ length: 1 });
    leave();
    wait(260);
    expect(openTab()).toBe('agents');
    menu.remove();
    wait(260);
    expect([openTab(), head()?.textContent, doubles.hidePreview.mock.calls.length]).toEqual([null, '', 1]);
    leave();
  });

  test('a button of the column with no list closes it sooner, and the list itself keeps it', () => {
    startCompact();
    over(button('agents'));
    over(button('stats'));
    wait(1000);
    expect(openTab()).toBeNull();
    over(button('agents'));
    wait(160);
    over(button('stats'));
    wait(100);
    over(must(el('.words').firstChild));
    wait(1000);
    expect(openTab()).toBe('agents');
    over(button('stats'));
    wait(200);
    expect(openTab()).toBeNull();
  });

  test('a button that names no tab opens nothing under the mouse; a click on it opens a list with no name', () => {
    startCompact();
    over(el('[data-unnamed]'));
    wait(160);
    expect(openTab()).toBeNull();
    run(() => pressedInColumn(el('[data-unnamed]'), byUser));
    expect(listOver.get()).toEqual({ tab: '', name: '', isPinned: true });
  });
});

describe('a click of the user', () => {
  test('on a tab with a list opens it to stay, with the keys in it, and closes it again', () => {
    startCompact();
    el('input').focus();
    run(() => expect(pressedInColumn(button('agents'), byUser)).toBe(true));
    expect([listOver.get()?.isPinned, document.activeElement?.id]).toEqual([true, 'sidebar-list-head']);
    over(button('memory'));
    wait(60);
    expect(listOver.get()).toMatchObject({ tab: 'memory', isPinned: true });
    leave();
    wait(1000);
    expect(openTab()).toBe('memory');
    run(() => pressedInColumn(button('memory'), byUser));
    expect([openTab(), document.activeElement]).toEqual([null, el('input')]);
  });

  test('over the list switches between its two lists, and on a tab with none goes on as usual', () => {
    startCompact();
    run(() => expect(pressedInColumn(button('plans'), byUser)).toBe(true));
    expect(doubles.showListOf).toHaveBeenLastCalledWith('plans');
    run(() => expect(pressedInColumn(button('stats'), byUser)).toBe(false));
    run(() => expect(pressedInColumn(button('agents'), unchecked<Event>({ isTrusted: false }))).toBe(false));
    run(() => setCompact(false, { remember: false }));
    run(() => expect(pressedInColumn(button('agents'), byUser)).toBe(false));
    expect(openTab()).toBeNull();
  });
});

describe('a shortcut', () => {
  test('opens the list asked for, or the one in sight, and Files on the one of the two that was there', () => {
    start();
    run(() => expect(openListOver('agents')).toBe(false));
    run(() => setCompact(true, { remember: false }));
    run(() => expect(openListOver('agents')).toBe(true));
    run(closeListOver);
    app.activeTab = 'plans';
    run(() => expect(openListOver('memory')).toBe(true));
    expect(doubles.showListOf).toHaveBeenLastCalledWith('plans');
    run(closeListOver);
    app.activeTab = 'stats';
    run(() => openListOver());
    expect(openTab()).toBe('projects');
    run(closeListOver);
    button('projects').classList.remove('active');
    run(() => expect(openListOver()).toBe(false));
  });

  test('draws a list that is there already only when something changed while it was away', () => {
    startCompact();
    doubles.drawn.tab = 'agents';
    run(() => openListOver('agents'));
    expect(doubles.showListOf).not.toHaveBeenCalled();
    app.projectsChangedWhileAway = true;
    run(() => openListOver('agents'));
    expect([doubles.showListOf.mock.calls.length, doubles.clearTabSearch.mock.calls.length]).toEqual([1, 0]);
  });

  test('gives the keys back to its button when they were nowhere, and leaves them where they are in the list', () => {
    startCompact();
    must(document.querySelector<SVGElement>('svg')).focus();
    run(() => openListOver('agents'));
    run(closeListOver);
    expect(document.activeElement).toBe(button('agents'));
    const gone = document.body.appendChild(document.createElement('input'));
    gone.focus();
    run(() => openListOver('memory'));
    gone.remove();
    run(closeListOver);
    expect(document.activeElement).toBe(button('memory'));
    el('.act').focus();
    run(() => openListOver('agents'));
    expect(document.activeElement).toBe(el('.act'));
    button('agents').remove();
    el('#sidebar-list-head').focus();
    run(closeListOver);
    expect(openTab()).toBeNull();
  });

  test('opens a list in a sidebar with no header, which then has no head to give the keys to', () => {
    startCompact();
    el('#sidebar-header').remove();
    run(() => openListOver('agents'));
    expect([openTab(), head()]).toEqual(['agents', null]);
  });
});

describe('in the list', () => {
  const opened = (tab = 'projects'): void => {
    startCompact();
    over(button(tab));
    wait(160);
  };

  test('a pick brings its tab into use and the list has done', () => {
    opened('agents');
    click(el('.name'));
    expect(doubles.picked).toHaveBeenCalledWith('agents');
    wait(0);
    expect(openTab()).toBeNull();
  });

  test('a click that picks nothing, or chooses several files, keeps it open from there on', () => {
    opened();
    click(el('.words'));
    expect(listOver.get()?.isPinned).toBe(true);
    click(el('.words'));
    click(el('.act'));
    for (const keys of [{ shiftKey: true }, { metaKey: true }, { ctrlKey: true }]) click(el('.name'), keys);
    wait(0);
    expect([openTab(), doubles.picked.mock.calls.length]).toEqual(['projects', 3]);
  });

  test('a project picked stays, as its sessions are under it; the map and what waits for the user open a page', () => {
    opened();
    click(el('.project'));
    wait(0);
    expect([openTab(), doubles.picked.mock.calls.length]).toEqual(['projects', 1]);
    click(el('#session-map-btn'));
    wait(0);
    expect([openTab(), doubles.picked.mock.calls.length]).toEqual([null, 2]);
    run(() => openListOver('projects'));
    click(el('.need-words'));
    wait(0);
    expect([openTab(), doubles.picked.mock.calls.length]).toEqual([null, 2]);
  });

  test('a click in the column, on nothing that is an element, or with nothing open is not a pick', () => {
    opened();
    click(button('stats'));
    click(must(el('.words').firstChild));
    expect(listOver.get()?.isPinned).toBe(false);
    run(closeListOver);
    click(el('.name'));
    expect(doubles.picked).not.toHaveBeenCalled();
  });
});

describe('what closes it from outside', () => {
  const pinned = (): void => {
    startCompact();
    run(() => openListOver('agents'));
  };

  test('a press on the page or in the column, and not one in the list or on a button with a list', () => {
    pinned();
    press(el('.words'));
    press(button('memory'));
    expect(openTab()).toBe('agents');
    press(button('stats'));
    expect(openTab()).toBeNull();
    press(el('.text'));
    run(() => openListOver('agents'));
    press(must(el('.text').firstChild));
    expect(openTab()).toBeNull();
    run(() => openListOver('agents'));
    const dialog = document.body.appendChild(document.createElement('div'));
    dialog.className = 'ask-overlay';
    dialog.getClientRects = () => unchecked<DOMRectList>({ length: 1 });
    press(el('.text'));
    escape();
    expect(openTab()).toBe('agents');
    dialog.remove();
  });

  test('Escape, but not while it is only under the mouse and the keys are on the page', () => {
    startCompact();
    over(button('agents'));
    wait(160);
    el('input').focus();
    expect(escape().defaultPrevented).toBe(false);
    run(() => document.dispatchEvent(new KeyboardEvent('keydown', { key: 'a' })));
    expect(openTab()).toBe('agents');
    el('.act').focus();
    expect(escape().defaultPrevented).toBe(true);
    expect(openTab()).toBeNull();
    expect(escape().defaultPrevented).toBe(false);
  });

  test('the keys going to a page inside this one', () => {
    pinned();
    run(() => window.dispatchEvent(new Event('blur')));
    expect(openTab()).toBe('agents');
    el('iframe').focus();
    run(() => window.dispatchEvent(new Event('blur')));
    expect(openTab()).toBeNull();
    run(() => window.dispatchEvent(new Event('blur')));
  });

  test('the button in its head, which brings the whole sidebar back on that list', () => {
    pinned();
    const chosen = vi.fn<() => void>();
    button('agents').addEventListener('click', chosen);
    click(el('#sidebar-list-head button'));
    expect([isCompact(), openTab(), chosen.mock.calls.length]).toEqual([false, null, 1]);
  });

  test('the button in its head over the list of the tab in use, which has nothing to press', () => {
    startCompact();
    run(() => openListOver('projects'));
    const chosen = vi.fn<() => void>();
    button('projects').addEventListener('click', chosen);
    click(el('#sidebar-list-head button'));
    expect([isCompact(), chosen.mock.calls.length]).toEqual([false, 0]);
    app.activeTab = 'stats';
    run(() => setCompact(true, { remember: false }));
    run(() => openListOver('agents'));
    button('agents').remove();
    click(el('#sidebar-list-head button'));
    expect(isCompact()).toBe(false);
  });
});
