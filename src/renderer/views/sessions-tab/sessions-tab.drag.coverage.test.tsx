// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Dragging a session into the split: which drops are allowed, the drag's start, the hint over the half it would take, the drop,
// the rows of the drawer made draggable for one press, and the listeners the page installs. Stand-ins: sessions-tab.scenarios.ts.
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { m, openSession, resetWorld } from './sessions-tab.scenarios';

vi.mock('../../terminal/terminal-manager', async () => (await import('./sessions-tab.scenarios')).factories.terminalManager());
vi.mock('../../app/shell/sidebar-controls', async () => (await import('./sessions-tab.scenarios')).factories.sidebarControls());
vi.mock('../../ui/context-menu', async () => (await import('./sessions-tab.scenarios')).factories.contextMenu());
vi.mock('../plans/controller', async () => (await import('./sessions-tab.scenarios')).factories.plansController());
vi.mock('../project-page/routing', async () => (await import('./sessions-tab.scenarios')).factories.routing());
vi.mock('../tiles/tile-view', async () => (await import('./sessions-tab.scenarios')).factories.tileView());
vi.mock('../projects/helpers-island', async () => (await import('./sessions-tab.scenarios')).factories.helpersIsland());
vi.mock('../project-flows/island', async () => (await import('./sessions-tab.scenarios')).factories.flowsIsland());
vi.mock('../overview/overview', async () => (await import('./sessions-tab.scenarios')).factories.overview());
vi.mock('../overview/panel', async () => (await import('./sessions-tab.scenarios')).factories.overviewPanel());

import * as tab from './sessions-tab';
import { openSessions } from '../../app/shell/state';
import { setSessionWindowInfo } from '../../app/shell/window-mode';
import { must } from '../../../../testing/must';
import { partly, unchecked } from '../../../../testing/stand-in';
import type { TerminalEntry } from '../../terminal/terminal-manager';
import { wireSessions } from '../../app/wire/sessions';

wireSessions();

beforeEach(() => {
  resetWorld(tab.sessionsTab);
  document.body.insertAdjacentHTML('beforeend', '<div id="terminals"><div id="pane"></div></div>');
  for (const id of ['a', 'b', 'd', 'e']) openSession(id);
});

afterEach(() => {
  vi.useRealTimers();
  document.body.innerHTML = '';
});

interface FakeTransfer {
  data: Record<string, string>;
  effectAllowed: string;
  dropEffect: string;
  types: string[];
  setData(type: string, value: string): void;
  getData(type: string): string;
}
function transfer(types: string[] = [tab.SESSION_DRAG_TYPE]): FakeTransfer {
  const t: FakeTransfer = {
    data: {},
    effectAllowed: '',
    dropEffect: '',
    types,
    setData(type, value) {
      t.data[type] = value;
    },
    getData(type) {
      return t.data[type] ?? '';
    },
  };
  return t;
}
function drag(init: { target?: Element | null; currentTarget?: Element | null; transfer?: FakeTransfer | null; x?: number; y?: number; related?: unknown } = {}): DragEvent & { prevented: boolean; stopped: boolean } {
  const event = {
    target: init.target ?? null,
    currentTarget: init.currentTarget ?? null,
    dataTransfer: init.transfer === undefined ? transfer() : init.transfer,
    clientX: init.x ?? 0,
    clientY: init.y ?? 0,
    relatedTarget: init.related ?? null,
    prevented: false,
    stopped: false,
    preventDefault() {
      event.prevented = true;
    },
    stopPropagation() {
      event.stopped = true;
    },
  };
  return unchecked<DragEvent & { prevented: boolean; stopped: boolean }>(event);
}
const pane = (): Element => must(document.getElementById('pane'));
const hint = (): HTMLElement | null => document.getElementById('session-drop-hint');

test('a session may be dropped beside another of the same project, open and alive, never on itself', () => {
  expect(tab.canDropSession('a', 'b')).toBe(true);
  expect(tab.canDropSession(null, 'b')).toBe(false);
  expect(tab.canDropSession('a', undefined)).toBe(false);
  expect(tab.canDropSession('a', 'a')).toBe(false);
  expect(tab.canDropSession('zzz', 'b')).toBe(false);
  expect(tab.canDropSession('a', 'd')).toBe(false);
  expect(tab.canDropSession('e', 'a')).toBe(false);
  expect(tab.canDropSession('a', 'e')).toBe(false);
  expect(tab.canDropSession('a', 'zzz')).toBe(false);
  openSession('b', { closed: true });
  expect(tab.canDropSession('b', 'a')).toBe(false);
  openSession('b', { shadow: true });
  expect(tab.canDropSession('b', 'a')).toBe(false);
  openSession('c');
  expect(tab.canDropSession('c', 'a')).toBe(false);
});

test('a drop works with the session or the target known only by its terminal entry', () => {
  openSessions.set('lone', partly<TerminalEntry>({ session: { sessionId: 'lone', projectId: 'p' } }));
  expect(tab.canDropSession('lone', 'a')).toBe(true);
  expect(tab.canDropSession('a', 'lone')).toBe(true);
  openSessions.set('bare', partly<TerminalEntry>({}));
  expect(tab.canDropSession('bare', 'a')).toBe(false);
});

test('a drag starts for an open session with its id and title; none for a stopped one', () => {
  const t = transfer();
  tab.startSessionDrag(drag({ transfer: t }), 'a');
  expect(tab.sessionsTab.dragId).toBe('a');
  expect(t.data[tab.SESSION_DRAG_TYPE]).toBe('a');
  expect(t.data['text/plain']).toBe('title a');
  expect(t.effectAllowed).toBe('move');

  const kept = transfer();
  kept.data['text/plain'] = 'mine';
  tab.startSessionDrag(drag({ transfer: kept }), 'b');
  expect(kept.data['text/plain']).toBe('mine');

  tab.sessionsTab.dragId = null;
  const header = document.createElement('div');
  header.className = 'tile-pane-header';
  const refused = drag({ currentTarget: header });
  tab.startSessionDrag(refused, 'nope');
  expect(refused.prevented).toBe(true);
  const row = drag({ currentTarget: document.createElement('div') });
  tab.startSessionDrag(row, null);
  expect(row.prevented).toBe(false);
  openSession('b', { closed: true });
  tab.startSessionDrag(drag({ currentTarget: header }), 'b');
  openSession('b', { shadow: true });
  tab.startSessionDrag(drag(), 'b');
  expect(tab.sessionsTab.dragId).toBeNull();
  tab.startSessionDrag(drag({ currentTarget: null }), 'nope');
});

test('the title of a session known only by its terminal entry goes with the drag', () => {
  openSessions.set('lone', partly<TerminalEntry>({ session: { sessionId: 'lone', projectId: 'p' } }));
  const t = transfer();
  tab.startSessionDrag(drag({ transfer: t }), 'lone');
  expect(t.data['text/plain']).toBe('title lone');
});

test("the drop hint is made once, hidden, in the page's body, and hides again", () => {
  expect(hint()).toBeNull();
  tab.hideSessionDropHint();
  const made = tab.sessionDropHint();
  expect(made.hidden).toBe(true);
  expect(made.parentElement).toBe(document.body);
  expect(tab.sessionDropHint()).toBe(made);
  made.hidden = false;
  tab.hideSessionDropHint();
  expect(made.hidden).toBe(true);
});

test('the drop under the pointer: the half of the pane it is over, or none', () => {
  const rect = { x: 0, y: 0, width: 100, height: 100 };
  const over = drag({ target: pane(), x: 10, y: 50 });
  expect(tab.sessionDropAt(over)).toBeNull();
  tab.sessionsTab.dragId = 'a';
  m.tileDropTargetAt.mockReturnValue(null);
  expect(tab.sessionDropAt(over)).toBeNull();
  m.tileDropTargetAt.mockReturnValue({ id: 'b' });
  expect(tab.sessionDropAt(over)).toBeNull();
  m.tileDropTargetAt.mockReturnValue({ id: 'd', rect });
  expect(tab.sessionDropAt(over)).toBeNull();
  m.tileDropTargetAt.mockReturnValue({ id: 'b', rect });
  expect(tab.sessionDropAt(over)).toEqual({ targetId: 'b', side: 'left', rect: { x: 0, y: 0, width: 50, height: 100 } });
  expect(tab.sessionDropAt(drag({ target: pane(), x: 500, y: 500 }))).toBeNull();
});

test('only a session drag over the terminals is theirs to place', () => {
  expect(tab.isSessionDragOverTerminals(drag({ target: pane() }))).toBe(false);
  tab.sessionsTab.dragId = 'a';
  expect(tab.isSessionDragOverTerminals(drag({ target: pane() }))).toBe(true);
  expect(tab.isSessionDragOverTerminals(drag({ target: document.body }))).toBe(false);
  expect(tab.isSessionDragOverTerminals(drag({ target: null }))).toBe(false);
  expect(tab.isSessionDragOverTerminals(drag({ target: pane(), transfer: transfer(['Files']) }))).toBe(false);
  expect(tab.isSessionDragOverTerminals(drag({ target: pane(), transfer: null }))).toBe(false);
  const untyped = transfer();
  Reflect.deleteProperty(untyped, 'types');
  expect(tab.isSessionDragOverTerminals(drag({ target: pane(), transfer: untyped }))).toBe(false);
});

test('dragenter and dragleave over the terminals stop there; elsewhere they go on', () => {
  tab.sessionsTab.dragId = 'a';
  const inside = drag({ target: pane() });
  tab.onSessionDragPass(inside);
  expect(inside.stopped).toBe(true);
  const outside = drag({ target: document.body });
  tab.onSessionDragPass(outside);
  expect(outside.stopped).toBe(false);
});

test('dragging over a pane lights the half it would take', () => {
  m.tileDropTargetAt.mockReturnValue({ id: 'b', rect: { x: 10, y: 20, width: 200, height: 100 } });
  tab.sessionsTab.dragId = 'a';
  const t = transfer();
  const over = drag({ target: pane(), transfer: t, x: 190, y: 70 });
  tab.onSessionDragOver(over);
  expect(over.stopped).toBe(true);
  expect(over.prevented).toBe(true);
  expect(t.dropEffect).toBe('move');
  expect(hint()?.hidden).toBe(false);
  expect(hint()?.style.left).toBe('110px');
  expect(hint()?.style.top).toBe('20px');
  expect(hint()?.style.width).toBe('100px');
  expect(hint()?.style.height).toBe('100px');

  m.tileDropTargetAt.mockReturnValue(null);
  const away = drag({ target: pane() });
  tab.onSessionDragOver(away);
  expect(away.prevented).toBe(false);
  expect(hint()?.hidden).toBe(true);
});

test('dragging over something that is not the terminals hides the hint, but only during a session drag', () => {
  tab.sessionDropHint().hidden = false;
  tab.onSessionDragOver(drag({ target: document.body }));
  expect(hint()?.hidden).toBe(false);
  tab.sessionsTab.dragId = 'a';
  tab.onSessionDragOver(drag({ target: document.body }));
  expect(hint()?.hidden).toBe(true);
});

test('dropping on a pane places the session there and ends the drag', () => {
  m.tileDropTargetAt.mockReturnValue({ id: 'b', rect: { x: 0, y: 0, width: 100, height: 100 } });
  tab.sessionsTab.dragId = 'a';
  const drop = drag({ target: pane(), x: 50, y: 5 });
  tab.onSessionDrop(drop);
  expect(drop.stopped).toBe(true);
  expect(drop.prevented).toBe(true);
  expect(m.placeTileDrop).toHaveBeenCalledWith('b', 'a', 'up');
  expect(tab.sessionsTab.dragId).toBeNull();
});

test('dropping where no half is under the pointer only ends the drag', () => {
  m.tileDropTargetAt.mockReturnValue(null);
  tab.sessionsTab.dragId = 'a';
  const drop = drag({ target: pane() });
  tab.onSessionDrop(drop);
  expect(drop.prevented).toBe(false);
  expect(m.placeTileDrop).not.toHaveBeenCalled();
  expect(tab.sessionsTab.dragId).toBeNull();
});

test('dropping anywhere else ends the drag a moment later, and without a drag does nothing', () => {
  vi.useFakeTimers();
  tab.onSessionDrop(drag({ target: document.body }));
  tab.sessionsTab.dragId = 'a';
  tab.onSessionDrop(drag({ target: document.body }));
  expect(tab.sessionsTab.dragId).toBe('a');
  vi.advanceTimersByTime(1);
  expect(tab.sessionsTab.dragId).toBeNull();
});

test('ending the drag clears it, hides the hint and puts the armed row back', () => {
  document.getElementById('terminals')?.insertAdjacentHTML('afterend', '<div id="sidebar"><div class="pane-session" data-session-id="a"></div></div>');
  const row = must(document.querySelector<HTMLElement>('.pane-session'));
  tab.armSessionRowDrag(partly<MouseEvent>({ button: 0, target: row }));
  expect(row.draggable).toBe(true);
  tab.sessionDropHint().hidden = false;
  tab.sessionsTab.dragId = 'a';
  tab.endSessionDrag();
  expect(tab.sessionsTab.dragId).toBeNull();
  expect(hint()?.hidden).toBe(true);
  expect(row.draggable).toBe(false);
});

test('the pointer leaving the window hides the hint, while a pointer moving to another element does not', () => {
  tab.sessionDropHint().hidden = false;
  tab.onSessionDragLeaveWindow(drag());
  expect(hint()?.hidden).toBe(false);
  tab.sessionsTab.dragId = 'a';
  tab.onSessionDragLeaveWindow(drag({ related: document.body }));
  expect(hint()?.hidden).toBe(false);
  tab.onSessionDragLeaveWindow(drag());
  expect(hint()?.hidden).toBe(true);
});

function sidebarRows(): { row: HTMLElement; inner: HTMLElement; button: HTMLElement } {
  document.body.insertAdjacentHTML('beforeend', '<div id="sidebar"><div class="pane-session" data-session-id="a"><span class="t"></span><button class="b"></button></div></div>');
  return { row: must(document.querySelector<HTMLElement>('.pane-session')), inner: must(document.querySelector<HTMLElement>('.t')), button: must(document.querySelector<HTMLElement>('.b')) };
}

test('a press on a row of an open session makes it draggable for that press; a press on its button, another button or a closed session does not', () => {
  const { row, inner, button } = sidebarRows();
  tab.armSessionRowDrag(partly<MouseEvent>({ button: 2, target: inner }));
  expect(row.draggable).toBe(false);
  tab.armSessionRowDrag(partly<MouseEvent>({ button: 0, target: document.body }));
  tab.armSessionRowDrag(partly<MouseEvent>({ button: 0, target: null }));
  tab.armSessionRowDrag(partly<MouseEvent>({ button: 0, target: button }));
  expect(row.draggable).toBe(false);
  openSession('a', { closed: true });
  tab.armSessionRowDrag(partly<MouseEvent>({ button: 0, target: inner }));
  expect(row.draggable).toBe(false);
  openSession('a', { shadow: true });
  tab.armSessionRowDrag(partly<MouseEvent>({ button: 0, target: inner }));
  expect(row.draggable).toBe(false);
  openSession('a');
  tab.armSessionRowDrag(partly<MouseEvent>({ button: 0, target: inner }));
  expect(row.draggable).toBe(true);
  expect(tab.sessionsTab.armedRow).toBe(row);
  // Already draggable: left as it was, nothing armed again.
  tab.disarmSessionRowDrag();
  expect(row.draggable).toBe(false);
  row.draggable = true;
  tab.armSessionRowDrag(partly<MouseEvent>({ button: 0, target: inner }));
  expect(tab.sessionsTab.armedRow).toBeNull();
});

test('a row of a group that reorders stays draggable when the press ends', () => {
  const { row, inner } = sidebarRows();
  tab.armSessionRowDrag(partly<MouseEvent>({ button: 0, target: inner }));
  row.dataset.orderGroup = 'pinned';
  tab.disarmSessionRowDrag();
  expect(row.draggable).toBe(true);
  tab.disarmSessionRowDrag();
});

test("a drag that starts on a row of the drawer starts the session's drag", () => {
  const { inner } = sidebarRows();
  const t = transfer();
  tab.onSessionRowDragStart(drag({ target: inner, transfer: t }));
  expect(tab.sessionsTab.dragId).toBe('a');
  tab.sessionsTab.dragId = null;
  tab.onSessionRowDragStart(drag({ target: document.body }));
  tab.onSessionRowDragStart(drag({ target: null }));
  expect(tab.sessionsTab.dragId).toBeNull();
});

test('once the page is ready the bar is built and every drag listener is on the document, once', () => {
  const { inner } = sidebarRows();
  document.body.insertAdjacentHTML('afterbegin', '<div id="terminal-area"></div>');
  tab.onSessionsTabPageReady();
  tab.onSessionsTabPageReady();
  expect(tab.sessionsTab.bar).not.toBeNull();

  inner.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, button: 0 }));
  expect(tab.sessionsTab.armedRow).not.toBeNull();
  inner.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, button: 0 }));
  expect(tab.sessionsTab.armedRow).toBeNull();

  inner.dispatchEvent(Object.assign(new Event('dragstart', { bubbles: true }), { dataTransfer: transfer() }));
  expect(tab.sessionsTab.dragId).toBe('a');
  pane().dispatchEvent(new Event('dragenter', { bubbles: true }));
  pane().dispatchEvent(new Event('dragleave', { bubbles: true }));
  m.tileDropTargetAt.mockReturnValue({ id: 'b', rect: { x: 0, y: 0, width: 10, height: 10 } });
  pane().dispatchEvent(Object.assign(new Event('dragover', { bubbles: true, cancelable: true }), { dataTransfer: transfer(), clientX: 1, clientY: 5 }));
  expect(hint()?.hidden).toBe(false);
  pane().dispatchEvent(Object.assign(new Event('drop', { bubbles: true, cancelable: true }), { dataTransfer: transfer(), clientX: 1, clientY: 5 }));
  expect(m.placeTileDrop).toHaveBeenCalledWith('b', 'a', 'left');
  tab.sessionsTab.dragId = 'a';
  document.dispatchEvent(new Event('dragend', { bubbles: true }));
  expect(tab.sessionsTab.dragId).toBeNull();
});

test('in a session window the page installs nothing', () => {
  setSessionWindowInfo({ sessionId: 'a' });
  tab.onSessionsTabPageReady();
  expect(tab.sessionsTab.bar).toBeNull();
});

test("the tab installs itself on the page's first DOMContentLoaded, only where the preload's api is", () => {
  const add = vi.spyOn(document, 'addEventListener');
  tab.installSessionsTab();
  expect(add).not.toHaveBeenCalled();
  Object.assign(window, { api: {} });
  document.body.insertAdjacentHTML('afterbegin', '<div id="terminal-area"></div>');
  tab.installSessionsTab();
  expect(add).toHaveBeenCalledWith('DOMContentLoaded', expect.any(Function), { once: true });
  document.dispatchEvent(new Event('DOMContentLoaded'));
  expect(tab.sessionsTab.bar).not.toBeNull();
  Reflect.deleteProperty(window, 'api');
  add.mockRestore();
});
