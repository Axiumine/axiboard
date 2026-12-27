// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Send and what another device sent, as the user sees them: from the bubble and
// from the window of its own. The main process is a fake one.
import { act } from 'react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import type { NotificationCounts, OwnCounts, UserNotification } from '../../../../shared/src/notifications-model';
import type { SendAnswer, SendTarget } from '../../../../shared/src/send-model';
import type { PickedFile, SavedSentFile } from '../../../common/ipc/sent-api';
import { instance, must } from '../../../../testing/must';

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const NONE: NotificationCounts = { unread: 0, read: 0, archived: 0 };
const PHONE: SendTarget = { id: 'p', name: 'Phone', online: true, ready: true };
const TABLET: SendTarget = { id: 't', name: 'Tablet', online: false, ready: true };
const OLD: SendTarget = { id: 'o', name: 'Old phone', online: true, ready: false };
const picked = (name: string, extra: Partial<PickedFile> = {}): PickedFile => ({ path: `/files/${name}`, name, size: 2048, problem: '', ...extra });

let items: UserNotification[] = [];
let targets: SendTarget[] = [];
const listeners = new Set<(counts: NotificationCounts, own?: OwnCounts) => void>();
const api = {
  getNotifications: vi.fn(() => Promise.resolve({ items, counts: NONE, more: false })),
  moveNotifications: vi.fn(() => Promise.resolve({ counts: NONE })),
  openNotification: vi.fn(() => Promise.resolve({ opened: true })),
  onNotificationsChanged: (listener: (counts: NotificationCounts, own?: OwnCounts) => void) => {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  },
  onGlobalSettingsChanged: () => undefined,
  getSetting: () => Promise.resolve(null),
  getWindowOnTop: () => Promise.resolve(false),
  getSendTargets: () => Promise.resolve(targets),
  chooseFilesToSend: vi.fn((): Promise<PickedFile[]> => Promise.resolve([])),
  describeFilesToSend: vi.fn((paths: string[]): Promise<PickedFile[]> => Promise.resolve(paths.map((path) => picked(path.split('/').at(-1) ?? '', { path })))),
  getPathForFile: (file: File) => (file.name === 'picture.png' ? '' : `/files/${file.name}`),
  sendNotification: vi.fn((): Promise<SendAnswer> => Promise.resolve({ sent: 1 })),
  saveSentFile: vi.fn((): Promise<SavedSentFile> => Promise.resolve({ canceled: true })),
  revealFile: vi.fn(() => Promise.resolve(true)),
  writeClipboard: vi.fn(() => Promise.resolve(true)),
};

const el = (selector: string): HTMLElement => must(document.querySelector<HTMLElement>(selector));
const written = (): string => instance(el('.send-text'), HTMLTextAreaElement).value;
const texts = (selector: string): (string | null)[] => [...document.querySelectorAll(selector)].map((node) => node.textContent);
const found = (name: string): HTMLButtonElement | undefined => [...document.querySelectorAll('button')].find((one) => one.textContent === name || one.getAttribute('aria-label') === name);
const button = (name: string): HTMLButtonElement => must(found(name));
/** Does it, then waits for the fake main process to have answered, and for what asked it to have gone on. */
const settle = (does: () => void) =>
  act(async () => {
    does();
    for (let turn = 0; turn < 10; turn++) await Promise.resolve();
  });
const click = (target: HTMLElement) =>
  settle(() => {
    target.click();
  });
const box = (name: string): HTMLInputElement => must([...document.querySelectorAll('.send-target')].find((one) => one.querySelector('.send-target-name')?.textContent === name)?.querySelector<HTMLInputElement>('input'));
const write = (text: string) =>
  settle(() => {
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')?.set?.call(el('.send-text'), text);
    el('.send-text').dispatchEvent(new Event('input', { bubbles: true }));
  });
/** What the mouse carries over the page. */
const drag = async (type: string, names: string[], { types = ['Files'], to = null }: { types?: string[]; to?: EventTarget | null } = {}): Promise<boolean> => {
  const files = names.map((name) => new File(['x'], name));
  const event = Object.assign(new Event(type, { bubbles: true, cancelable: true }), { dataTransfer: types.length ? { types, files } : null, relatedTarget: to });
  await settle(() => {
    el('.send-drop').dispatchEvent(event);
  });
  return event.defaultPrevented;
};

// Each page has modules of its own, and so one dialog: here each test is a page.
let page: typeof import('./install');
let tabFigures: (typeof import('../sidebar/tab-figures'))['tabFigures'];

async function openWindow(): Promise<void> {
  document.body.innerHTML = '<div id="notifications-window"></div>';
  await settle(() => {
    page.installNotificationsWindow();
  });
}

async function openMain(): Promise<void> {
  document.body.innerHTML = '<button id="notifications-btn"></button>';
  await settle(() => {
    page.startNotifications();
  });
}

async function openSend(): Promise<void> {
  await openWindow();
  await click(button('Send'));
}

/** The dialog's own button, not the one that opened it. */
const go = () => click(el('.gg-dialog-primary'));

beforeEach(async () => {
  vi.resetModules();
  page = await import('./install');
  ({ tabFigures } = await import('../sidebar/tab-figures'));
  Object.assign(window, { api: api });
  items = [];
  targets = [PHONE, TABLET, OLD];
  listeners.clear();
});

afterEach(async () => {
  // A dialog left open would hear the drops of the next test.
  const close = document.querySelector<HTMLElement>('.gg-dialog-cancel') ?? document.querySelector<HTMLElement>('.gg-dialog-primary');
  if (close) await click(close);
  vi.clearAllMocks();
});

test('from the bubble: it closes, and what is written stays whatever is pressed', async () => {
  await openMain();
  await click(el('#notifications-btn'));
  expect([...document.querySelectorAll('.notif-head button')].map((one) => one.getAttribute('aria-label') ?? one.textContent)).toEqual(['Send', 'Open Notifications in a window of its own', 'Close']);
  await click(button('Send'));
  expect([document.querySelector('.notif-bubble'), el('.send-dialog h3').textContent]).toEqual([null, 'Send']);
  await write('Look at this');
  await settle(() => {
    document.body.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
  });
  expect(written()).toBe('Look at this');
  await click(button('Cancel'));
  expect(document.querySelector('.send-dialog')).toBeNull();
});

test('in its window, before the pin; a text goes to every device', async () => {
  await openWindow();
  expect([...document.querySelectorAll('.notif-head button')].map((one) => one.className)).toEqual(['notif-send', 'tool-window-btn']);
  await click(button('Send'));
  expect(texts('.send-target')).toEqual(['All devices', 'Phone', 'TabletOffline: gets it when it connects', 'Old phoneUpdate the app to receive']);
  expect([box('All devices').checked, box('Phone').checked, box('Old phone').disabled]).toEqual([true, false, true]);
  await write('Hi');
  await go();
  expect(api.sendNotification).toHaveBeenCalledWith({ to: 'all', text: 'Hi', paths: [] });
  expect(document.querySelector('.send-dialog')).toBeNull();
});

test('only to the devices ticked', async () => {
  await openSend();
  await write('Hi');
  await click(box('Phone'));
  await click(box('Tablet'));
  expect([box('All devices').checked, box('Phone').checked, box('Tablet').checked]).toEqual([false, true, true]);
  await click(box('Phone'));
  await go();
  expect(api.sendNotification).toHaveBeenCalledWith({ to: ['t'], text: 'Hi', paths: [] });
});

test('why it does not go is said, and what was written stays', async () => {
  await openSend();
  await go();
  expect(el('.gg-dialog-error').textContent).toBe('Write something or add a file');
  await write('Hi');
  await click(box('All devices'));
  await go();
  expect(el('.gg-dialog-error').textContent).toBe('Choose who to send it to');
  expect(api.sendNotification).not.toHaveBeenCalled();
  await click(box('All devices'));
  api.sendNotification.mockResolvedValueOnce({ error: 'There is no device to send it to' });
  await go();
  expect(el('.gg-dialog-error').textContent).toBe('There is no device to send it to');
  expect(written()).toBe('Hi');
});

test('with no device paired it says how to have one', async () => {
  targets = [];
  await openSend();
  expect(el('.send-none').textContent).toContain('pair a phone or another computer');
  expect(document.querySelector('.send-to')).toBeNull();
});

test('files are chosen, each once, and taken away', async () => {
  await openSend();
  api.chooseFilesToSend.mockResolvedValueOnce([picked('a.pdf'), picked('b.mp4')]).mockResolvedValueOnce([picked('a.pdf'), picked('c.apk')]);
  await click(button('Choose files…'));
  await click(button('Choose files…'));
  expect(texts('.send-file')).toEqual(['a.pdf2 KB', 'b.mp42 KB', 'c.apk2 KB']);
  await click(button('Remove b.mp4'));
  await go();
  expect(api.sendNotification).toHaveBeenCalledWith({ to: 'all', text: '', paths: ['/files/a.pdf', '/files/c.apk'] });
});

test('files are dropped, anywhere in the window', async () => {
  await openSend();
  expect(await drag('dragover', ['a.pdf'])).toBe(true);
  expect(el('.send-drop').classList.contains('dragging')).toBe(true);
  await drag('dragleave', ['a.pdf'], { to: document.body });
  expect(el('.send-drop').classList.contains('dragging')).toBe(true);
  await drag('dragleave', ['a.pdf']);
  expect(el('.send-drop').classList.contains('dragging')).toBe(false);
  await drag('dragover', ['a.pdf']);
  await drag('drop', ['a.pdf', 'b.mp4']);
  expect(el('.send-drop').classList.contains('dragging')).toBe(false);
  expect(texts('.send-file-name')).toEqual(['a.pdf', 'b.mp4']);
  expect(await drag('drop', [], { types: ['text/plain'] })).toBe(false);
  expect(await drag('drop', [], { types: [] })).toBe(false);
});

test('what cannot go is said beside it, and stops the send until it is removed', async () => {
  await openSend();
  api.describeFilesToSend.mockResolvedValueOnce([picked('photos', { problem: 'photos is a folder: send its files, or a zip of it' })]);
  await drag('drop', ['photos', 'picture.png']);
  expect(api.describeFilesToSend).toHaveBeenCalledWith(['/files/photos']);
  expect(texts('.send-file.problem')).toEqual(['photos is a folder: send its files, or a zip of it', 'picture.png is not a file of this computer']);
  await write('Hi');
  await go();
  expect(el('.gg-dialog-error').textContent).toBe('photos is a folder: send its files, or a zip of it');
  await click(button('Remove photos'));
  await click(button('Remove picture.png'));
  await go();
  expect(api.sendNotification).toHaveBeenCalledTimes(1);
});

const sent = (extra: Partial<UserNotification> = {}): UserNotification => ({
  id: 7,
  sessionId: '',
  kind: 'sent',
  title: 'From Phone',
  body: 'Look at this',
  session: 'From Phone',
  project: null,
  count: 1,
  box: 'unread',
  createdAt: 0,
  lastAt: 0,
  files: [{ id: 'f1', name: 'a.pdf', size: 2048 }],
  ...extra,
});

test('what came is opened there, and read; no session opens', async () => {
  items = [sent()];
  await openWindow();
  expect([el('.notif-open').title, el('.notif-about').textContent]).toEqual(['Open it', 'a.pdf']);
  await click(el('.notif-open'));
  expect([el('.send-dialog h3').textContent, el('.sent-text').textContent, texts('.send-file-name')]).toEqual(['From Phone', 'Look at this', ['a.pdf']]);
  expect(api.moveNotifications).toHaveBeenCalledWith([7], 'read');
  expect(api.openNotification).not.toHaveBeenCalled();
  await click(button('Copy text'));
  expect(api.writeClipboard).toHaveBeenCalledWith('Look at this');
  expect(button('Copied')).toBeDefined();
  await click(button('Close'));
  expect(document.querySelector('.send-dialog')).toBeNull();
});

test('one read before is only opened, and may have files alone', async () => {
  items = [
    sent({
      box: 'read',
      body: '',
      files: [
        { id: 'f1', name: 'a.pdf', size: 2048 },
        { id: 'f2', name: 'old.zip', size: 1, gone: true },
      ],
    }),
  ];
  await openWindow();
  expect(el('.notif-about').textContent).toBe('2 files');
  await click(el('.notif-open'));
  expect(api.moveNotifications).not.toHaveBeenCalled();
  expect(document.querySelector('.sent-text')).toBeNull();
  expect(texts('.send-file')).toEqual(['a.pdf2 KBSave…', 'old.zipNo longer available']);
});

test('a text alone has no files under it', async () => {
  items = [sent({ files: [] })];
  await openWindow();
  await click(el('.notif-open'));
  expect(document.querySelector('.send-files')).toBeNull();
});

test('its file is saved where the user says, then shown there', async () => {
  items = [sent()];
  await openWindow();
  await click(el('.notif-open'));
  await click(button('Save a.pdf'));
  expect([found('Show in folder'), document.querySelector('.send-file-problem')]).toEqual([undefined, null]);
  api.saveSentFile.mockResolvedValueOnce({ error: 'a.pdf was not saved: the disk is full' });
  await click(button('Save a.pdf'));
  expect(el('.send-file-problem').textContent).toBe('a.pdf was not saved: the disk is full');
  api.saveSentFile.mockResolvedValueOnce({ saved: '/Downloads/a.pdf' });
  await click(button('Save a.pdf'));
  expect(document.querySelector('.send-file-problem')).toBeNull();
  await click(button('Show in folder'));
  expect(api.revealFile).toHaveBeenCalledWith('/Downloads/a.pdf');
});

test('the bell counts what was sent to the computer too', async () => {
  await openMain();
  await settle(() => {
    for (const listener of listeners) listener({ ...NONE, unread: 1 }, { desktop: { ...NONE, unread: 2 }, p: { ...NONE, unread: 9 } });
  });
  expect(tabFigures.get().notifications).toBe('3');
});
