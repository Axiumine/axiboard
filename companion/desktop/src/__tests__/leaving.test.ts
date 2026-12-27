/** @jest-environment node */
// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { CHANNEL } from '../channels';
import { fakeElectron, type FakeWindow } from '../testing/fake-electron';

// How the windows of Axiboard Remote close, and the app quits, while something in a page is not saved.

const mockComputer = fakeElectron();
// The packages of desktop/ are not always installed where these tests run.
jest.mock('electron', () => mockComputer.electron(), { virtual: true });
jest.mock('ws', () => ({ WebSocket: class {} }), { virtual: true });
jest.mock('../../../../src/main/secret-box', () => ({ createSecretBoxFor: () => ({}), isReleaseBuild: () => false }));

const { asked, says, windowAt } = mockComputer;
/** How often its page was asked to close. */
const asks = (window: FakeWindow) => mockComputer.told(window).filter((value) => (value as { type: string }).type === 'close').length;
/** The user said what becomes of what is not saved, and then nothing holds the page. */
const answers = (window: FakeWindow, goes: boolean) => {
  if (goes) window.webContents.isHeld = false;
  says(window, CHANNEL.windowAnswer, goes);
};
const settle = async () => {
  for (let turn = 0; turn < 5; turn++) await Promise.resolve();
};

const system = process.platform;
let dir: string;
let main: FakeWindow;
const app = { quit: () => mockComputer.app.quit() };

beforeEach(async () => {
  dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'axiboard-remote-')));
  Object.defineProperty(process, 'platform', { value: 'linux' });
  mockComputer.start(dir);
  jest.resetModules();
  // It starts as it is loaded.
  jest.requireActual('../main');
  await settle();
  main = windowAt(0);
  main.show();
  says(main, CHANNEL.ready);
});

afterEach(() => {
  Object.defineProperty(process, 'platform', { value: system });
  fs.rmSync(dir, { recursive: true, force: true });
});

describe('the main window with something unsaved in its page', () => {
  const ways: [string, () => void][] = [
    ['its close button', () => main.close()],
    ['Quit', () => app.quit()],
  ];

  it.each(ways)('stays with %s until the user said what becomes of it, and then goes', (_name, leave) => {
    main.webContents.isHeld = true;
    leave();
    expect(main.isGone).toBe(false);
    expect(asks(main)).toBe(1);
    answers(main, true);
    expect(main.isGone).toBe(true);
  });

  it.each(ways)('stays when the answer to %s is Cancel, and is asked again the next time', (_name, leave) => {
    main.webContents.isHeld = true;
    leave();
    answers(main, false);
    expect(main.isGone).toBe(false);
    expect(mockComputer.hasQuit).toBe(false);
    leave();
    expect(asks(main)).toBe(2);
    answers(main, true);
    expect(main.isGone).toBe(true);
  });

  it('comes out of the tray to ask, and after Cancel its close button hides it as before', () => {
    says(main, CHANNEL.keepRunning, 'Office');
    main.webContents.isHeld = true;
    main.close();
    expect(main.isShown).toBe(false);
    expect(asks(main)).toBe(0);
    app.quit();
    expect(main.isShown).toBe(true);
    expect(asks(main)).toBe(1);
    answers(main, false);
    main.close();
    expect(main.isGone).toBe(false);
    expect(main.isShown).toBe(false);
    expect(asks(main)).toBe(1);
    app.quit();
    answers(main, true);
    expect(mockComputer.hasQuit).toBe(true);
  });

  it('is not asked twice once it was let go, even if its page holds still', () => {
    main.webContents.isHeld = true;
    main.close();
    says(main, CHANNEL.windowAnswer, true);
    expect(main.isGone).toBe(true);
    expect(asks(main)).toBe(1);
  });

  it('holds neither the end of the session of the system nor the loading of its page again', () => {
    main.webContents.isHeld = true;
    expect(main.isLetGo()).toBe(true);
    expect(asks(main)).toBe(0);
    main.emit('query-session-end');
    main.close();
    expect(main.isGone).toBe(true);
    expect(asks(main)).toBe(0);
  });
});

it('goes at once with nothing unsaved', () => {
  app.quit();
  expect(mockComputer.hasQuit).toBe(true);
  expect(asks(main)).toBe(0);
});

describe('a window of its own', () => {
  let own: FakeWindow;

  beforeEach(() => {
    says(main, CHANNEL.windowOpen, JSON.stringify({ kind: 'project', projectId: 'p' }), 'Shop');
    own = windowAt(1);
    says(own, CHANNEL.ready);
  });

  it('asks its page before it closes, and stays when that says so', () => {
    own.close();
    expect(asks(own)).toBe(1);
    says(own, CHANNEL.windowAnswer, false);
    expect(own.isGone).toBe(false);
    own.close();
    says(own, CHANNEL.windowAnswer, true);
    expect(own.isGone).toBe(true);
    expect(main.isGone).toBe(false);
  });

  it('is settled first when the app quits, then the main one; one that stays keeps both', async () => {
    main.webContents.isHeld = true;
    app.quit();
    expect([asks(own), asks(main)]).toEqual([1, 0]);
    says(own, CHANNEL.windowAnswer, false);
    await settle();
    expect([own.isGone, main.isGone, asks(main)]).toEqual([false, false, 0]);

    app.quit();
    says(own, CHANNEL.windowAnswer, true);
    await settle();
    expect(own.isGone).toBe(true);
    expect([main.isGone, asks(main)]).toEqual([false, 1]);
    answers(main, true);
    expect(mockComputer.hasQuit).toBe(true);
  });

  it('closes with the others when the computer in use is about to change, and says when one stayed', async () => {
    const { webContents: page } = main;
    const closeAll = () => asked.get(CHANNEL.windowsClose)?.({ sender: page, senderFrame: page.mainFrame });
    const stays = closeAll();
    says(own, CHANNEL.windowAnswer, false);
    expect(await stays).toBe(false);
    const goes = closeAll();
    says(own, CHANNEL.windowAnswer, true);
    expect(await goes).toBe(true);
    expect(main.isGone).toBe(false);
  });
});
