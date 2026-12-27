// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { beforeEach, describe, expect, it, jest } from '@jest/globals';

import { queryClient } from '@/remote/query';
import { factoryModels, factoryPreflight, saveFactorySettings, settle, whileBusy } from '../queries';

const mockRequest = jest.fn<(method: string, params?: unknown[], options?: unknown) => Promise<unknown>>();

// Hoisted above the imports by jest: the calls reach the computer through this.
jest.mock('@/store/connection', () => ({
  request: (method: string, params?: unknown[], options?: unknown) => mockRequest(method, params, options),
  useCapability: () => true,
  useConnection: () => true,
}));

beforeEach(() => {
  jest.restoreAllMocks();
  mockRequest.mockReset();
  queryClient.clear();
});

describe('settle', () => {
  it('gives back what the computer answered, and reads the state again', async () => {
    const invalidate = jest.spyOn(queryClient, 'invalidateQueries');
    mockRequest.mockResolvedValue({ ok: true });
    await expect(settle('p1', { op: 'pause', on: true })).resolves.toEqual({ ok: true });
    expect(mockRequest).toHaveBeenCalledWith('factory-action', ['p1', { op: 'pause', on: true }], undefined);
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ['factory', 'p1'] });
  });

  it('answers as soon as the computer did, however long the state takes to be read again (the buttons wait for the answer, not for that)', async () => {
    // A state that is read again over a connection that has gone quiet takes a minute to give up: 20 seconds a try, and a retry.
    jest.spyOn(queryClient, 'invalidateQueries').mockReturnValue(new Promise<void>(() => {}));
    mockRequest.mockResolvedValue({ ok: true });
    await expect(settle('p1', { op: 'pause', on: true })).resolves.toEqual({ ok: true });
  });

  it("tells the computer's refusal as the computer wrote it", async () => {
    mockRequest.mockResolvedValue({ error: 'Type the project name to confirm.' });
    await expect(settle('p1', { op: 'autonomy', to: 'merge' })).resolves.toEqual({ error: 'Type the project name to confirm.' });
  });

  it('tells a call that failed in the same way, and never throws', async () => {
    mockRequest.mockRejectedValue(new Error('The computer did not answer'));
    await expect(settle('p1', { op: 'seen' })).resolves.toEqual({ error: 'The computer did not answer' });
  });
});

describe('saveFactorySettings', () => {
  it('answers as soon as the computer did, as settle does', async () => {
    jest.spyOn(queryClient, 'invalidateQueries').mockReturnValue(new Promise<void>(() => {}));
    mockRequest.mockResolvedValue({ ok: true, settings: {} });
    await expect(saveFactorySettings('p1', {})).resolves.toEqual({ ok: true, settings: {} });
  });

  it('sends the patch and gives back the settings the computer kept', async () => {
    const settings = { concurrency: 2 };
    mockRequest.mockResolvedValue({ ok: true, settings });
    await expect(saveFactorySettings('p1', { concurrency: 5 })).resolves.toEqual({ ok: true, settings });
    expect(mockRequest).toHaveBeenCalledWith('save-factory-settings', ['p1', { concurrency: 5 }], undefined);
  });

  it("throws the computer's reason, and reads the state again either way", async () => {
    const invalidate = jest.spyOn(queryClient, 'invalidateQueries');
    mockRequest.mockResolvedValue({ error: 'The settings of this project could not be saved.' });
    await expect(saveFactorySettings('p1', {})).rejects.toThrow('could not be saved');
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ['factory', 'p1'] });
  });
});

describe('the checks and the model list', () => {
  it('checks a folder of the project', async () => {
    mockRequest.mockResolvedValue({ items: [], local: false, maxLevel: 'merge' });
    await expect(factoryPreflight('p1', '/repo')).resolves.toEqual({ items: [], local: false, maxLevel: 'merge' });
    expect(mockRequest).toHaveBeenCalledWith('factory-preflight', ['p1', '/repo'], { timeoutMs: 60_000 });
  });

  it("reads OpenRouter's models, again when asked", async () => {
    mockRequest.mockResolvedValue({ models: [], readAt: '2026-12-18T10:00:00.000Z', stale: false });
    await factoryModels(false);
    expect(mockRequest).toHaveBeenLastCalledWith('factory-models', ['openrouter', { refresh: false }], { timeoutMs: 60_000 });
    await factoryModels(true);
    expect(mockRequest).toHaveBeenLastCalledWith('factory-models', ['openrouter', { refresh: true }], { timeoutMs: 60_000 });
  });
});

describe('whileBusy', () => {
  it('raises the flag for the work and puts it down when the work answers', async () => {
    const flags: boolean[] = [];
    await expect(
      whileBusy(
        (busy) => flags.push(busy),
        async () => {
          expect(flags).toEqual([true]);
          return 'done';
        },
      ),
    ).resolves.toBe('done');
    expect(flags).toEqual([true, false]);
  });

  it('puts the flag down when the work throws, so no button stays dead', async () => {
    const flags: boolean[] = [];
    await expect(
      whileBusy(
        (busy) => flags.push(busy),
        () => Promise.reject(new Error('boom')),
      ),
    ).rejects.toThrow('boom');
    expect(flags).toEqual([true, false]);
  });
});
