// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A phone is let in by an administrator of the Mac, who compares six digits: the
// same that the program there shows (mac/screen/tests/PhonesTests.swift).
import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import nacl from 'tweetnacl';

import { letPhoneIn } from '@/screen-yes/let-in';
import { toBase64 } from '@axiboard/shared/remote-protocol';

const mockRequest = jest.fn<(method: string, params: unknown[], options?: unknown) => Promise<unknown>>();
const mockMake = jest.fn<(name: string) => Promise<string>>();
const mockRemove = jest.fn<(name: string) => Promise<void>>();
jest.mock('@/remote/random', () => ({}));
jest.mock('@/store/connection', () => ({ request: (method: string, params: unknown[], options?: unknown) => mockRequest(method, params, options) }));
jest.mock('../../../modules/axiboard-signing', () => ({ makeSigningKey: (name: string) => mockMake(name), removeSigningKey: (name: string) => mockRemove(name) }));

const bytes = (length: number, value: number) => new Uint8Array(length).fill(value);
const KEY = toBase64(new Uint8Array([4, ...bytes(64, 1)]));
const PHONE_NUMBER = toBase64(bytes(32, 2));
const NAME = 'axiboard.screen.mac';

beforeEach(() => {
  jest.clearAllMocks();
  jest.spyOn(nacl, 'randomBytes').mockReturnValue(bytes(32, 2));
  mockMake.mockResolvedValue(KEY);
  mockRemove.mockResolvedValue(undefined);
  mockRequest.mockImplementation(async (method) => (method === 'meet-screen-phone' ? { number: toBase64(bytes(32, 3)) } : { ok: true }));
});

describe('letting a phone in', () => {
  it('promises the key, shows the digits, and only then gives the key', async () => {
    const seen: unknown[] = [];
    mockRequest.mockImplementation(async (method, params) => {
      seen.push([method, ...params]);
      return method === 'meet-screen-phone' ? { number: toBase64(bytes(32, 3)) } : { ok: true };
    });
    await letPhoneIn('mac', (code) => seen.push(code));
    expect(seen).toEqual([['meet-screen-phone', expect.stringMatching(/^MrPhT5vx\+V0/)], '683 986', ['add-screen-phone', KEY, PHONE_NUMBER]]);
    expect(mockMake).toHaveBeenCalledWith(NAME);
    expect(mockRemove).not.toHaveBeenCalled();
    // The administrator has two minutes, and a request of a phone ends after twenty seconds.
    expect(mockRequest.mock.calls[1]?.[2]).toEqual({ timeoutMs: expect.any(Number) });
    expect((mockRequest.mock.calls[1]?.[2] as { timeoutMs: number }).timeoutMs).toBeGreaterThan(125_000);
  });

  it('keeps no key when the Mac did not take it', async () => {
    mockRequest.mockRejectedValue(new Error('It was cancelled on the Mac, so nothing changed.'));
    const showCode = jest.fn();
    await expect(letPhoneIn('mac', showCode)).rejects.toThrow('cancelled on the Mac');
    expect(showCode).not.toHaveBeenCalled();
    expect(mockRemove).toHaveBeenCalledWith(NAME);
  });
});
