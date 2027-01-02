// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { beforeEach, describe, expect, it, jest } from '@jest/globals';

const mockNative = {
  state: () => 'ready',
  publicKey: async (_name: string) => 'a2V5',
  makeKey: async (_name: string) => 'bmV3',
  removeKey: jest.fn(async (_name: string) => {}),
  sign: jest.fn(async (_name: string, _text: string, _title: string, _words: string) => 'c2lnbmVk'),
};
let mockHas = true;
jest.mock('expo', () => ({ requireOptionalNativeModule: () => (mockHas ? mockNative : null) }));

const WORDS = { title: 'Say yes', words: 'Look at “Safari”' };

/** The module as it loads with the native part, or without. */
function load(has: boolean): typeof import('..') {
  mockHas = has;
  let loaded: typeof import('..') | undefined;
  jest.isolateModules(() => {
    loaded = jest.requireActual<typeof import('..')>('..');
  });
  return loaded!;
}

beforeEach(() => {
  jest.clearAllMocks();
});

describe('the key that signs a yes to the screen', () => {
  it('is made, read, used and deleted by its name', async () => {
    const signing = load(true);
    expect(signing.signingState()).toBe('ready');
    expect(await signing.signingKey('mac')).toBe('a2V5');
    expect(await signing.makeSigningKey('mac')).toBe('bmV3');
    expect(await signing.signText('mac', 'dGV4dA==', WORDS)).toBe('c2lnbmVk');
    expect(mockNative.sign).toHaveBeenCalledWith('mac', 'dGV4dA==', WORDS.title, WORDS.words);
    await signing.removeSigningKey('mac');
    expect(mockNative.removeKey).toHaveBeenCalledWith('mac');
  });

  it('is none without the native part, and nothing breaks', async () => {
    const signing = load(false);
    expect(signing.signingState()).toBe('none');
    expect(await signing.signingKey('mac')).toBeNull();
    await expect(signing.makeSigningKey('mac')).rejects.toMatchObject({ code: 'UNAVAILABLE' });
    await expect(signing.signText('mac', 'dGV4dA==', WORDS)).rejects.toMatchObject({ code: 'UNAVAILABLE' });
    await expect(signing.removeSigningKey('mac')).resolves.toBeUndefined();
  });
});
