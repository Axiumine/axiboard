// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The notification center as the user sees it: in the bubble the bell opens, with
// its number, and in its own window. The main process is a fake one that keeps
// the boxes and tells every change, as notification-center.ts does.
import { act } from 'react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import type { NotificationBox, NotificationCounts, UserNotification } from '../../../../shared/src/notifications-model';
import { setProjectWindowInfo } from '../../app/shell/window-mode';
import { tabFigures } from '../sidebar/tab-figures';
import { bubbleBeside, bubblePlace } from './NotificationsBubble';
import { installNotifications, installNotificationsWindow, startNotifications } from './install';
import { must } from '../../../../testing/must';

const NOW = Date.UTC(2026, 11, 16, 12);
const MINUTE = 60_000;

let items: UserNotification[] = [];
let more = false;
let gone = false;
let settings: { notificationsNumber?: boolean } | null = null;
/** Who follows the changes: the bell, and the center while it is open. */
const listeners = new Set<(counts: NotificationCounts) => void>();
const settingsListeners = new Set<(change: unknown) => void>();

const item = (id: number, extra: Partial<UserNotification> = {}): UserNotification => ({
  id,
  sessionId: `s${id}`,
  kind: 'finished',
  title: `Session ${id}`,
  body: 'Finished and is waiting for you',
  session: `Session ${id}`,
  project: 'Shop',
  count: 1,
  box: 'unread',
  createdAt: NOW,
  lastAt: NOW - id * MINUTE,
  ...extra,
});
const counts = (): NotificationCounts => {
  const of = (box: NotificationBox): number => items.filter((one) => one.box === box).length;
  return { unread: of('unread'), read: of('read'), archived: of('archived') };
};
const changed = () => {
  for (const listener of listeners) listener(counts());
  return Promise.resolve({ counts: counts() });
};
const put = (picked: (one: UserNotification) => boolean, box: NotificationBox) => {
  items = items.map((one) => (picked(one) ? { ...one, box } : one));
  return changed();
};
const drop = (picked: (one: UserNotification) => boolean) => {
  items = items.filter((one) => !picked(one));
  return changed();
};
const api = {
  getNotifications: vi.fn((box: NotificationBox, before?: { id: number }) =>
    Promise.resolve({
      items: before ? [item(99, { box })] : items.filter((one) => one.box === box),
      counts: counts(),
      more: more && !before,
    }),
  ),
  moveNotifications: vi.fn((ids: number[], to: NotificationBox): Promise<unknown> => put((one) => ids.includes(one.id), to)),
  moveAllNotifications: vi.fn((from: NotificationBox, to: NotificationBox) => put((one) => one.box === from, to)),
  deleteNotifications: vi.fn((ids: number[]) => drop((one) => ids.includes(one.id))),
  deleteAllNotifications: vi.fn((box: NotificationBox) => drop((one) => one.box === box)),
  openNotification: vi.fn((id: number) => put((one) => one.id === id, 'read').then(() => ({ opened: !gone }))),
  onNotificationsChanged: (listener: (counts: NotificationCounts) => void) => {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  },
  onGlobalSettingsChanged: (listener: (change: unknown) => void) => {
    settingsListeners.add(listener);
  },
  getSetting: () => Promise.resolve(settings),
  openToolWindow: vi.fn(() => Promise.resolve(true)),
  getWindowOnTop: () => Promise.resolve(false),
  setWindowOnTop: vi.fn((on: boolean) => Promise.resolve(on)),
};

const el = (selector: string): HTMLElement => must(document.querySelector<HTMLElement>(selector));
const texts = (selector: string): (string | null)[] => [...document.querySelectorAll(selector)].map((node) => node.textContent);
const button = (name: string): HTMLElement => must([...document.querySelectorAll<HTMLElement>('button')].find((one) => one.textContent === name || one.getAttribute('aria-label') === name));
const click = (target: HTMLElement) =>
  act(async () => {
    target.click();
    await Promise.resolve();
  });
const key = (name: string) =>
  act(async () => {
    document.dispatchEvent(new KeyboardEvent('keydown', { key: name, bubbles: true, cancelable: true }));
    await Promise.resolve();
  });

async function openBubble(): Promise<void> {
  await act(async () => {
    startNotifications();
    await Promise.resolve();
  });
  await click(el('#notifications-btn'));
}

beforeEach(() => {
  vi.useFakeTimers({ now: NOW, toFake: ['Date', 'setInterval', 'clearInterval'] });
  Object.assign(window, { api: api });
  items = [];
  more = false;
  gone = false;
  settings = null;
  listeners.clear();
  settingsListeners.clear();
  document.body.innerHTML = '<button id="notifications-btn" class="sidebar-tab" aria-label="Notifications"></button>';
});

afterEach(async () => {
  // A bubble left open would hear the keys of the next test.
  if (document.querySelector('.notif-bubble')) await click(button('Close'));
  setProjectWindowInfo(null);
  tabFigures.set({});
  vi.clearAllMocks();
  vi.useRealTimers();
});

test('the bell has the number of the unread ones, and follows it', async () => {
  items = [item(1), item(2), item(3, { box: 'read' })];
  await act(async () => {
    startNotifications();
    await Promise.resolve();
  });
  expect(el('#notifications-btn').querySelectorAll('svg')).toHaveLength(1);
  expect(tabFigures.get().notifications).toBe('2');
  await act(async () => {
    await api.moveNotifications([1, 2], 'read');
  });
  expect(tabFigures.get().notifications).toBe('');
});

test('Settings hides the number, and brings it back', async () => {
  items = [item(1)];
  settings = { notificationsNumber: false };
  await act(async () => {
    startNotifications();
    await Promise.resolve();
  });
  expect(tabFigures.get().notifications ?? '').toBe('');
  const save = (notificationsNumber: boolean) => {
    act(() => {
      for (const listener of settingsListeners) listener({ settings: { notificationsNumber } });
    });
  };
  save(true);
  expect(tabFigures.get().notifications).toBe('1');
  save(false);
  expect(tabFigures.get().notifications).toBe('');
});

test('the bell is set up as the page is parsed, and not where there is no sidebar', async () => {
  installNotifications();
  expect(el('#notifications-btn').childElementCount).toBe(0);
  await act(async () => {
    window.dispatchEvent(new Event('DOMContentLoaded'));
    await Promise.resolve();
  });
  expect(el('#notifications-btn').childElementCount).toBe(1);

  document.body.innerHTML = '<button id="notifications-btn"></button>';
  setProjectWindowInfo({ projectId: 'p1' });
  startNotifications();
  expect(el('#notifications-btn').childElementCount).toBe(0);
  document.body.innerHTML = '';
  expect(() => {
    startNotifications();
  }).not.toThrow();
});

test('the bubble lists the unread ones: what, when, where from, and how many times in the icon', async () => {
  items = [item(1, { count: 3 }), item(2, { kind: 'agent', title: 'Tests pass', body: '', project: null }), item(3, { body: '', project: null })];
  await openBubble();
  expect(document.activeElement).toBe(el('.notif-bubble'));
  expect(texts('.notif-box')).toEqual(['Unread3', 'Read0', 'Archived0']);
  expect(texts('.notif-title')).toEqual(['Session 1', 'Tests pass', 'Session 3']);
  expect(texts('.notif-time')).toEqual(['1m ago', '2m ago', '3m ago']);
  expect(texts('.notif-body')).toEqual(['Finished and is waiting for you']);
  expect(texts('.notif-about')).toEqual(['Shop', 'Session 2']);
  expect(texts('.notif-icon .tab-figure')).toEqual(['3']);
  expect([...document.querySelectorAll('.notif-icon')].map((icon) => icon.getAttribute('aria-label'))).toEqual(['Finished, 3 times', 'From the agent', 'Finished']);
  act(() => {
    vi.advanceTimersByTime(MINUTE);
  });
  expect(texts('.notif-time')).toEqual(['2m ago', '3m ago', '4m ago']);
});

test('one moves through the boxes with its own buttons, and is deleted from the archive', async () => {
  items = [item(1)];
  await openBubble();
  await click(button('Mark as read: Session 1'));
  expect(texts('.notif-empty')).toEqual(['Nothing to read.']);
  await click(button('Read1'));
  await click(button('Mark as unread: Session 1'));
  await click(button('Unread1'));
  await click(button('Mark as read: Session 1'));
  await click(button('Read1'));
  await click(button('Archive: Session 1'));
  await click(button('Archived1'));
  await click(button('Mark as read: Session 1'));
  await click(button('Read1'));
  await click(button('Archive: Session 1'));
  await click(button('Archived1'));
  await click(button('Delete: Session 1'));
  expect(items).toEqual([]);
  expect(texts('.notif-empty')).toEqual(['Nothing in the archive.']);
});

test('a whole box goes at once, up to the newest in sight; an empty one offers nothing', async () => {
  items = [item(1), item(2)];
  await openBubble();
  expect(texts('.notif-all-btn')).toEqual(['Mark all as read', 'Archive all', 'Delete all']);
  await click(button('Mark all as read'));
  expect(api.moveAllNotifications).toHaveBeenCalledWith('unread', 'read', NOW - MINUTE);
  expect(texts('.notif-all-btn')).toEqual([]);
  await click(button('Read2'));
  expect(texts('.notif-all-btn')).toEqual(['Mark all as unread', 'Archive all', 'Delete all']);
  await click(button('Mark all as unread'));
  await click(button('Unread2'));
  await click(button('Archive all'));
  expect(items.map((one) => one.box)).toEqual(['archived', 'archived']);
});

test('Delete all asks first: Cancel and Escape keep them and the bubble, Continue deletes', async () => {
  items = [item(1), item(2)];
  await openBubble();
  await click(button('Delete all'));
  expect(texts('.gg-confirm-dialog .add-project-hint')).toEqual(['Delete the 2 unread notifications? It cannot be undone.']);
  await click(button('Cancel'));
  await click(button('Delete all'));
  await key('Escape');
  expect(document.querySelector('.gg-confirm-dialog')).toBeNull();
  expect(el('.notif-bubble')).not.toBeNull();
  expect(api.deleteAllNotifications).not.toHaveBeenCalled();
  await click(button('Delete all'));
  await click(button('Continue'));
  expect(api.deleteAllNotifications).toHaveBeenCalledWith('unread', NOW - MINUTE);
  expect(items).toEqual([]);
});

test('a click opens the session and closes the bubble; when there is none it says so and stays', async () => {
  items = [item(1), item(2)];
  await openBubble();
  gone = true;
  await click(el('.notif-open'));
  expect(texts('.notif-problem')).toEqual(['Its session is not in Axiboard any more.']);
  gone = false;
  await click(el('.notif-open'));
  expect(api.openNotification).toHaveBeenLastCalledWith(2);
  expect(document.querySelector('.notif-bubble')).toBeNull();
});

test('why a change was refused is said until the next one', async () => {
  items = [item(1)];
  await openBubble();
  api.moveNotifications.mockResolvedValueOnce({ error: 'Not now.' });
  await click(button('Mark as read: Session 1'));
  expect(texts('.notif-problem')).toEqual(['Not now.']);
  await click(button('Mark as read: Session 1'));
  expect(texts('.notif-problem')).toEqual([]);
});

test('a long box shows its older ones when asked', async () => {
  items = [item(1)];
  more = true;
  await openBubble();
  await click(button('Show older'));
  expect(api.getNotifications).toHaveBeenLastCalledWith('unread', { lastAt: NOW - MINUTE, id: 1 });
  expect(texts('.notif-title')).toEqual(['Session 1', 'Session 99']);
  expect(texts('.notif-more')).toEqual([]);
});

test('a slower answer for the box before does not replace the one in sight', async () => {
  items = [item(1), item(2, { box: 'read' })];
  await openBubble();
  let answer: () => void = () => undefined;
  api.getNotifications.mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        answer = () => {
          resolve({ items: [item(1)], counts: counts(), more: false });
        };
      }),
  );
  await click(button('Archived0'));
  await click(button('Read1'));
  await act(async () => {
    answer();
    await Promise.resolve();
  });
  expect(texts('.notif-title')).toEqual(['Session 2']);
  const asked = api.getNotifications.mock.calls.length;
  await click(button('Read1'));
  expect(api.getNotifications).toHaveBeenCalledTimes(asked);
});

const press = (target: EventTarget) =>
  act(async () => {
    target.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
    await Promise.resolve();
  });

test('a press outside, Escape, its X and the bell close the bubble; a press in it and other keys do not', async () => {
  const bell = el('#notifications-btn');
  await openBubble();
  expect([bell.classList.contains('open'), bell.getAttribute('aria-expanded')]).toEqual([true, 'true']);
  await press(el('.notif-boxes'));
  await press(bell);
  await key('a');
  expect(el('.notif-bubble')).not.toBeNull();
  await press(document.body);
  expect(document.querySelector('.notif-bubble')).toBeNull();
  expect([bell.classList.contains('open'), bell.getAttribute('aria-expanded')]).toEqual([false, 'false']);
  for (const close of [() => key('Escape'), () => click(button('Close')), () => click(bell)]) {
    await click(bell);
    expect(el('.notif-bubble')).not.toBeNull();
    await close();
    expect(document.querySelector('.notif-bubble')).toBeNull();
  }
});

test('a press on the question before a delete leaves the bubble open', async () => {
  items = [item(1)];
  await openBubble();
  await click(button('Delete all'));
  await press(el('.gg-confirm-dialog'));
  expect(el('.notif-bubble')).not.toBeNull();
  await click(button('Cancel'));
});

test('the bubble hangs from the bell, as wide as the sidebar and no lower than its bottom', () => {
  const sidebar = { left: 0, right: 344, top: 0, bottom: 800 };
  expect(bubblePlace({ left: 190, right: 220, top: 10, bottom: 45 }, sidebar)).toEqual({ left: 8, top: 55, width: 328, maxHeight: 737, tail: 197 });
  expect(bubblePlace({ left: 0, right: 20, top: 10, bottom: 45 }, sidebar).tail).toBe(22);
  expect(bubblePlace({ left: 330, right: 344, top: 10, bottom: 45 }, sidebar).tail).toBe(306);
});

test('it keeps its place in the sidebar when the window changes size', async () => {
  let bottom = 800;
  document.body.innerHTML = '<div id="sidebar"><button id="notifications-btn"></button></div>';
  el('#sidebar').getBoundingClientRect = () => new DOMRect(0, 0, 344, bottom);
  el('#notifications-btn').getBoundingClientRect = () => new DOMRect(190, 10, 30, 35);
  await openBubble();
  const { style } = el('.notif-bubble');
  expect([style.left, style.top, style.width, style.maxHeight, style.getPropertyValue('--tail')]).toEqual(['8px', '55px', '328px', '737px', '197px']);
  bottom = 500;
  act(() => {
    window.dispatchEvent(new Event('resize'));
  });
  expect(style.maxHeight).toBe('437px');
});

test('the bubble opens the center in a window of its own instead', async () => {
  await openBubble();
  await click(button('Open Notifications in a window of its own'));
  expect(api.openToolWindow).toHaveBeenCalledWith('notifications');
  expect(document.querySelector('.notif-bubble')).toBeNull();
});

test('its window has the same center with a pin, and stays when a session opens', async () => {
  installNotificationsWindow();
  items = [item(1), item(2)];
  document.body.innerHTML = '<div id="notifications-window"></div>';
  await act(async () => {
    installNotificationsWindow();
    await Promise.resolve();
  });
  await click(el('#tool-window-pin'));
  expect(api.setWindowOnTop).toHaveBeenCalledWith(true);
  await click(el('.notif-open'));
  expect(api.openNotification).toHaveBeenCalledWith(1);
  expect(texts('.notif-title')).toEqual(['Session 2']);
});

test('beside a compact sidebar the bubble is as wide as the whole one, and reaches down to the bell its tail points at', () => {
  const column = { left: 0, right: 48, top: 0, bottom: 800 };
  expect(bubbleBeside({ left: 8, right: 40, top: 100, bottom: 130 }, column, 344)).toEqual({ left: 58, top: 78, width: 328, minHeight: 59, maxHeight: 714, tail: 37 });
  // A bell low in the column: the bubble keeps its height, and the tail goes down to the bell.
  expect(bubbleBeside({ left: 8, right: 40, top: 740, bottom: 770 }, column, 344)).toMatchObject({ top: 372, tail: 383 });
});

test('in the column of a compact sidebar the bubble opens beside it, with the width the sidebar was left at', async () => {
  for (const [style, width] of [
    ['', '328px'],
    ['width: 400px', '384px'],
  ] as const) {
    document.body.innerHTML = '<div id="sidebar" class="collapsed"><button id="notifications-btn" class="sidebar-tab" aria-label="Notifications"></button></div>';
    el('#sidebar').style.cssText = style;
    await openBubble();
    expect(el('.notif-bubble').classList.contains('is-beside')).toBe(true);
    expect(el('.notif-bubble').style.width).toBe(width);
    await click(button('Close'));
  }
});
