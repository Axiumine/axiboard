// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { beforeEach, describe, expect, it, jest } from '@jest/globals';

// The JavaScript side of the Android module, with the native module present and absent (iOS, a computer, an older build).

const mockRemove = jest.fn();
const mockNative = {
  take: jest.fn(async (..._args: unknown[]) => ({ kind: 'text', text: 'a link' })),
  addListener: jest.fn((..._args: unknown[]) => ({ remove: mockRemove })),
};
let mockPresent: typeof mockNative | null = mockNative;
jest.mock('expo', () => ({ requireOptionalNativeModule: () => mockPresent }));

const load = () => {
  let module!: typeof import('..');
  jest.isolateModules(() => {
    module = jest.requireActual<typeof import('..')>('..');
  });
  return module;
};

beforeEach(() => {
  mockPresent = mockNative;
  jest.clearAllMocks();
});

describe('a build that can be shared to', () => {
  it('takes what waits with the limits, and listens until stopped', async () => {
    const share = load();
    expect(share.sharingAvailable).toBe(true);
    await expect(share.takeShare(10, 20)).resolves.toEqual({ kind: 'text', text: 'a link' });
    expect(mockNative.take).toHaveBeenCalledWith(10, 20);
    const heard = jest.fn();
    const stop = share.watchShares(heard);
    expect(mockNative.addListener).toHaveBeenCalledWith('onShare', heard);
    expect(mockRemove).not.toHaveBeenCalled();
    stop();
    expect(mockRemove).toHaveBeenCalledTimes(1);
  });
});

describe('a build without the module', () => {
  it('gets nothing and has nothing to stop', async () => {
    mockPresent = null;
    const share = load();
    expect(share.sharingAvailable).toBe(false);
    await expect(share.takeShare(10, 20)).resolves.toBeNull();
    share.watchShares(jest.fn())();
    expect(mockNative.addListener).not.toHaveBeenCalled();
  });
});
