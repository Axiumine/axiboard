// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A phone is let in by an administrator of the Mac, who compares the code of its
// key: the same that the program there makes (mac/screen/tests/PhonesTests.swift).
import { beforeEach, describe, expect, it, jest } from '@jest/globals';

import { letPhoneIn } from '@/screen-yes/let-in';
import { toBase64 } from '@axiboard/shared/remote-protocol';

const mockRequest = jest.fn<(method: string, params: unknown[], options?: { timeoutMs: number }) => Promise<unknown>>();
const mockMake = jest.fn<(name: string) => Promise<string>>();
const mockRemove = jest.fn<(name: string) => Promise<void>>();
jest.mock('@/store/connection', () => ({ request: (method: string, params: unknown[], options?: { timeoutMs: number }) => mockRequest(method, params, options) }));
jest.mock('../../../modules/axiboard-signing', () => ({ makeSigningKey: (name: string) => mockMake(name), removeSigningKey: (name: string) => mockRemove(name) }));

const KEY = toBase64(new Uint8Array([4, ...new Uint8Array(64).fill(1)]));
const NAME = 'axiboard.screen.mac';

beforeEach(() => {
  jest.clearAllMocks();
  mockMake.mockResolvedValue(KEY);
  mockRemove.mockResolvedValue(undefined);
});

describe('letting a phone in', () => {
  it('shows the code of its own key before it gives the key', async () => {
    const seen: unknown[] = [];
    mockRequest.mockImplementation(async (method, params) => {
      seen.push([method, ...params]);
      return { ok: true };
    });
    await letPhoneIn('mac', (code) => seen.push(code));
    expect(seen).toEqual(['HA4W 9LH3 YYUU YEMZ', ['add-screen-phone', KEY]]);
    expect(mockMake).toHaveBeenCalledWith(NAME);
    expect(mockRemove).not.toHaveBeenCalled();
    // The administrator has two minutes, and a request of a phone ends after twenty seconds.
    expect(mockRequest.mock.calls[0]?.[2]?.timeoutMs).toBeGreaterThan(125_000);
  });

  it('keeps no key when the Mac did not take it', async () => {
    mockRequest.mockRejectedValue(new Error('It was cancelled on the Mac, so nothing changed.'));
    await expect(letPhoneIn('mac', () => {})).rejects.toThrow('cancelled on the Mac');
    expect(mockRemove).toHaveBeenCalledWith(NAME);
  });
});
