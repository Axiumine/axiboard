// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import { Alert, Linking } from 'react-native';

import { openTerminalLink } from '../open-link';

// A tap on a web address or on an interface's axiboard-ui:// in the terminal.

const mockRequest = jest.fn<(method: string, params: string[]) => Promise<unknown>>();
const mockOpened: unknown[] = [];
let mockCan = true;
jest.mock('@/store/connection', () => ({ hasCapability: () => mockCan, useConnection: { getState: () => ({ status: {} }) }, request: (method: string, params: string[]) => mockRequest(method, params) }));
jest.mock('@/genui/store', () => ({ openGenUi: (shown: unknown) => mockOpened.push(shown) }));

const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
const openURL = jest.spyOn(Linking, 'openURL');
const settled = () => new Promise((done) => setTimeout(done, 0));

beforeEach(() => {
  mockCan = true;
  mockOpened.length = 0;
  mockRequest.mockReset();
  alert.mockClear();
  openURL.mockReset().mockResolvedValue(undefined);
});

describe('a link in the terminal', () => {
  it('opens a web address in the browser, and says when that fails', async () => {
    expect(openTerminalLink({ type: 'web', url: 'https://example.com/a', asks: false }, 's1')).toBe(true);
    expect(openURL).toHaveBeenCalledWith('https://example.com/a');
    openURL.mockRejectedValueOnce(new Error('No browser.'));
    openTerminalLink({ type: 'web', url: 'https://example.com/b' }, 's1');
    openURL.mockRejectedValueOnce('no');
    openTerminalLink({ type: 'web', url: 'https://example.com/c' }, 's1');
    await settled();
    expect(alert.mock.calls).toEqual([
      ['Could not open it', 'No browser.'],
      ['Could not open it', 'no'],
    ]);
  });

  it('shows the address first when the text may say another one', () => {
    openTerminalLink({ type: 'web', url: 'https://example.com/a', asks: true }, 's1');
    expect(openURL).not.toHaveBeenCalled();
    const [title, address, buttons] = alert.mock.calls[0];
    expect([title, address]).toEqual(['Open this link?', 'https://example.com/a']);
    buttons!.find(({ text }) => text === 'Open')!.onPress!();
    expect(openURL).toHaveBeenCalledWith('https://example.com/a');
  });

  it('opens what an agent showed, for the session of the terminal', async () => {
    mockRequest.mockResolvedValueOnce({ title: 'Form', source: 'root = Card()', sessionId: 'older' });
    expect(openTerminalLink({ type: 'ui', id: 'aB3dE6gH9j' }, 's1')).toBe(true);
    await settled();
    expect(mockRequest).toHaveBeenCalledWith('get-gen-ui', ['aB3dE6gH9j']);
    expect(mockOpened).toEqual([{ title: 'Form', source: 'root = Card()', sessionId: 's1' }]);
  });

  it('says why an interface does not open', async () => {
    mockRequest.mockResolvedValueOnce(null).mockRejectedValueOnce(new Error('Offline.')).mockRejectedValueOnce('gone');
    for (let times = 0; times < 3; times++) openTerminalLink({ type: 'ui', id: 'aB3dE6gH9j' }, 's1');
    mockCan = false;
    openTerminalLink({ type: 'ui', id: 'aB3dE6gH9j' }, 's1');
    await settled();
    expect(alert.mock.calls.map(([, words]) => words).sort()).toEqual(['Offline.', 'This interface is no longer available.', 'Update Axiboard on the computer to see it here.', 'gone']);
    expect(mockOpened).toEqual([]);
  });

  it('leaves the other messages of the page to the terminal', () => {
    for (const message of [{ type: 'file', reference: 'a.ts' }, { type: 'web', url: 'javascript:alert(1)' }, { type: 'web' }, { type: 'ui' }]) expect(openTerminalLink(message, 's1')).toBe(false);
    expect(openURL).not.toHaveBeenCalled();
  });
});
