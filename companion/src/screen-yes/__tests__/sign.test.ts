// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A yes to the screen is signed after the user saw what the signed bytes say.
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { Alert, Platform } from 'react-native';

import { answerScreenQuestion } from '@/screen-yes/sign';
import { encodeUtf8, toBase64 } from '@axiboard/shared/remote-protocol';

const mockRequest = jest.fn<(method: string, params: unknown[]) => Promise<unknown>>();
const mockSign = jest.fn<(name: string, text: string, shown: { title: string; words: string }) => Promise<string>>();
const mockRemove = jest.fn<(name: string) => Promise<void>>();
let mockDesktop: { desktopKey: string } | null = { desktopKey: 'mac' };
jest.mock('@/store/connection', () => ({ request: (method: string, params: unknown[]) => mockRequest(method, params), useConnection: { getState: () => ({ desktop: mockDesktop }) } }));
jest.mock('../../../modules/axiboard-signing', () => ({ signText: (...args: [string, string, { title: string; words: string }]) => mockSign(...args), removeSigningKey: (name: string) => mockRemove(name) }));

const WISH = { app: 'Safari', computer: 'Desk', for: 'axiboard-screen-yes', hands: true, minutes: 15, number: 'AAAA', version: 1 };
const WORDS = 'Look at “Safari” on “Desk”, and use the mouse and the keyboard in it, for 15 minutes';
const textOf = (wish: object) => toBase64(encodeUtf8(JSON.stringify(wish)));
const { OS } = Platform;
const alert = jest.spyOn(Alert, 'alert');

/** The user answers the phone's own question with the button of this name. */
const press = (label: string) => alert.mockImplementation((_title, _words, buttons) => buttons?.find(({ text }) => text === label)?.onPress?.());
const failing = (code: string) => mockSign.mockRejectedValue(Object.assign(new Error('The phone could not sign'), { code }));
const answers = () => mockRequest.mock.calls.filter(([method]) => method === 'answer-screen-question').map(([, params]) => params);

beforeEach(() => {
  jest.clearAllMocks();
  Platform.OS = 'android';
  mockDesktop = { desktopKey: 'mac' };
  mockSign.mockResolvedValue('c2lnbmVk');
  mockRemove.mockResolvedValue(undefined);
  mockRequest.mockImplementation(async (method) => (method === 'get-screen-yes-text' ? { text: textOf(WISH) } : { ok: true }));
});

afterEach(() => {
  Platform.OS = OS;
});

describe('the answer to a question about the screen', () => {
  it('signs a yes with the words of what is signed, and sends the two together', async () => {
    expect(await answerScreenQuestion('q1', true)).toEqual({ ok: true });
    expect(mockSign).toHaveBeenCalledWith('axiboard.screen.mac', textOf(WISH), { title: expect.any(String), words: WORDS });
    expect(answers()).toEqual([['q1', true, { text: textOf(WISH), signature: 'c2lnbmVk' }]]);
    expect(alert).not.toHaveBeenCalled();
  });

  it('signs nothing for a no', async () => {
    expect(await answerScreenQuestion('q1', false)).toEqual({ ok: true });
    expect(answers()).toEqual([['q1', false]]);
    expect(mockSign).not.toHaveBeenCalled();
  });

  it('shows the words first on an iPhone, which signs as soon as it sees the face', async () => {
    Platform.OS = 'ios';
    press('Cancel');
    expect(await answerScreenQuestion('q1', true)).toBeNull();
    expect(alert).toHaveBeenCalledWith(expect.any(String), WORDS, expect.any(Array));
    expect(mockSign).not.toHaveBeenCalled();
    press('Sign');
    expect(await answerScreenQuestion('q1', true)).toEqual({ ok: true });
    expect(answers()).toHaveLength(1);
  });

  it('leaves the question open when the user cancels', async () => {
    failing('CANCELLED');
    expect(await answerScreenQuestion('q1', true)).toBeNull();
    expect([answers(), mockRemove.mock.calls]).toEqual([[], []]);
  });

  it('asks to be let in again once the fingerprints changed', async () => {
    for (const code of ['CHANGED', 'NO_KEY']) {
      failing(code);
      await expect(answerScreenQuestion('q1', true)).rejects.toThrow('Let this phone in again');
      expect(mockRemove).toHaveBeenLastCalledWith('axiboard.screen.mac');
    }
    failing('FAILED');
    await expect(answerScreenQuestion('q1', true)).rejects.toThrow('could not sign');
    expect(mockRemove).toHaveBeenCalledTimes(2);
    expect(answers()).toEqual([]);
  });

  it('signs no text that it does not know whole, and none without a computer', async () => {
    mockRequest.mockResolvedValue({ text: textOf({ ...WISH, also: 'the files' }) });
    await expect(answerScreenQuestion('q1', true)).rejects.toThrow('Update the app');
    mockDesktop = null;
    await expect(answerScreenQuestion('q1', true)).rejects.toThrow('No computer');
    expect(mockSign).not.toHaveBeenCalled();
  });
});
