/** @jest-environment node */
// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { CHANNEL } from '../channels';
import { fakeElectron, type FakeWindow } from '../testing/fake-electron';

// The texts a screen starts from, carried with its address from a window of Axiboard Remote to the main one.

const mockComputer = fakeElectron();
jest.mock('electron', () => mockComputer.electron(), { virtual: true });
jest.mock('ws', () => ({ WebSocket: class {} }), { virtual: true });
jest.mock('../../../../src/main/secret-box', () => ({ createSecretBoxFor: () => ({}), isReleaseBuild: () => false }));

const { says, windowAt } = mockComputer;
const system = process.platform;
let dir: string;
let main: FakeWindow;

beforeEach(async () => {
  dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'axiboard-remote-')));
  Object.defineProperty(process, 'platform', { value: 'linux' });
  mockComputer.start(dir);
  jest.resetModules();
  jest.requireActual('../main');
  for (let turn = 0; turn < 5; turn++) await Promise.resolve();
  main = windowAt(0);
  main.show();
  says(main, CHANNEL.ready);
});

afterEach(() => {
  Object.defineProperty(process, 'platform', { value: system });
  fs.rmSync(dir, { recursive: true, force: true });
});

const pushed = () => (mockComputer.told(main) as { type: string }[]).filter((value) => value.type === 'push');

describe('a page a window of its own opens in the main one', () => {
  it('has its texts with it', () => {
    says(main, CHANNEL.windowInMain, '/agents/ask', '{"ask":{}}');
    expect(pushed()).toEqual([{ type: 'push', path: '/agents/ask', carried: '{"ask":{}}' }]);
  });

  it('goes without what is not a text, or too long a one', () => {
    says(main, CHANNEL.windowInMain, '/a', { ask: {} });
    says(main, CHANNEL.windowInMain, '/b', 'x'.repeat(1_000_001));
    expect(pushed()).toEqual([
      { type: 'push', path: '/a' },
      { type: 'push', path: '/b' },
    ]);
  });
});
