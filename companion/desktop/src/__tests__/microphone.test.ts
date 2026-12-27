/** @jest-environment node */
// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { afterEach, beforeEach, expect, it, jest } from '@jest/globals';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { CHANNEL } from '../channels';
import { fakeElectron, FakeWindow } from '../testing/fake-electron';

// What the pages of Axiboard Remote are told of the windows, as a page closes
// its microphone when its window is no longer in front (dictation/microphone.web.ts),
// and how the system is asked for the microphone.

const mockComputer = fakeElectron();
// The packages of desktop/ are not always installed where these tests run.
jest.mock('electron', () => mockComputer.electron(), { virtual: true });
jest.mock('ws', () => ({ WebSocket: class {} }), { virtual: true });
let mockIsLocked = false;
jest.mock('../../../../src/main/screen/lock', () => ({ screenLock: () => async () => mockIsLocked }));
jest.mock('../../../../src/main/secret-box', () => ({ createSecretBoxFor: () => ({}), isReleaseBuild: () => false }));

const settle = async () => {
  for (let turn = 0; turn < 5; turn++) await Promise.resolve();
};
const system = process.platform;
let dir: string;

async function start(platform: string): Promise<FakeWindow> {
  Object.defineProperty(process, 'platform', { value: platform });
  mockComputer.start(dir);
  jest.resetModules();
  jest.requireActual('../main');
  await settle();
  const main = mockComputer.windowAt(0);
  mockComputer.says(main, CHANNEL.ready);
  return main;
}
const isInFront = (window: FakeWindow) => mockComputer.told(window, CHANNEL.focus);

beforeEach(() => {
  dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'axiboard-remote-')));
});
afterEach(() => {
  jest.useRealTimers();
  mockIsLocked = false;
  Object.defineProperty(process, 'platform', { value: system });
  fs.rmSync(dir, { recursive: true, force: true });
});

it('a window that is left, minimized or put in the tray is no longer in front', async () => {
  const main = await start('linux');
  main.emit('focus');
  main.emit('blur');
  expect(isInFront(main)).toEqual([true, false]);
  main.emit('minimize');
  expect(isInFront(main)).toEqual([true, false, false]);
  mockComputer.says(main, CHANNEL.keepRunning, 'Office');
  main.close();
  expect([main.isGone, main.isShown]).toEqual([false, false]);
  expect(isInFront(main)).toEqual([true, false, false, false]);
});

it('no window is in front of a locked screen, and the one that was is again once it is unlocked', async () => {
  const main = await start('win32');
  mockComputer.says(main, CHANNEL.windowOpen, JSON.stringify({ kind: 'project', projectId: 'p' }), 'Shop');
  const own = mockComputer.windowAt(1);
  mockComputer.says(own, CHANNEL.ready);
  own.hasFocus = true;
  mockComputer.power.emit('lock-screen');
  expect([isInFront(main), isInFront(own)]).toEqual([[false], [false]]);
  mockComputer.power.emit('unlock-screen');
  expect([isInFront(main), isInFront(own)]).toEqual([
    [false, false],
    [false, true],
  ]);
});

const asksFor = (window: FakeWindow, mediaTypes: string[], isMainFrame = true) =>
  new Promise<boolean>((answer) => {
    mockComputer.asksPermission!(window.webContents, 'media', answer, { isMainFrame, mediaTypes });
  });

it('a Mac asks its user for the microphone, and the page has their answer', async () => {
  const main = await start('darwin');
  const asked = jest.fn(async () => true);
  mockComputer.allowsMicrophone = asked;
  expect(await asksFor(main, ['video'])).toBe(true);
  expect(await asksFor(main, ['audio'], false)).toBe(false);
  expect(asked).not.toHaveBeenCalled();
  expect(await asksFor(main, ['audio'])).toBe(true);
  expect(asked).toHaveBeenCalledTimes(1);
  asked.mockResolvedValueOnce(false);
  expect(await asksFor(main, ['audio'])).toBe(false);
  asked.mockRejectedValueOnce(new Error('no'));
  expect(await asksFor(main, ['audio'])).toBe(false);
});

it('elsewhere the system has its own say, and the app asks nothing', async () => {
  // On Linux the lock is looked for as long as a dictation may last: by a real clock, the test's process would stay for it.
  jest.useFakeTimers();
  const main = await start('linux');
  mockComputer.allowsMicrophone = async () => {
    throw new Error('there is no such question here');
  };
  expect(await asksFor(main, ['audio'])).toBe(true);
});

it('on Linux the lock is found out while a microphone is open, and no window is in front any more', async () => {
  jest.useFakeTimers();
  const main = await start('linux');
  main.hasFocus = true;
  await jest.advanceTimersByTimeAsync(60_000);
  await asksFor(main, ['audio']);
  mockIsLocked = true;
  await jest.advanceTimersByTimeAsync(5_000);
  expect(isInFront(main)).toEqual([false]);
  mockIsLocked = false;
  await jest.advanceTimersByTimeAsync(5_000);
  expect(isInFront(main)).toEqual([false, true]);
});
