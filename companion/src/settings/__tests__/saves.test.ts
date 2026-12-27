// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { QueryObserver } from '@tanstack/react-query';
import { ACCENT_DEFAULT } from '@axiboard/shared/settings-model';

import { queryClient } from '@/remote/query';
import { saveKnowledgeConfig, type KnowledgeConfig } from '../knowledge';
import { saveGlobalSettings } from '../queries';

const mockRequest = jest.fn<(method: string, params?: unknown[]) => Promise<unknown>>();

// Hoisted above the imports by jest: the saves call the computer through this.
jest.mock('@/store/connection', () => ({
  request: (method: string, params?: unknown[]) => mockRequest(method, params),
  useCapability: () => true,
  useConnection: () => true,
}));

beforeEach(() => {
  mockRequest.mockReset();
  queryClient.clear();
});
// The cache keeps a timer for what nothing reads any more.
afterEach(() => {
  queryClient.clear();
});

describe('saveKnowledgeConfig', () => {
  it('keeps the settings the computer read after the save, and gives them back', async () => {
    const keys = { auto_index_limit: 'count' } as const;
    queryClient.setQueryData<KnowledgeConfig>(['knowledge-config'], { values: { auto_index_limit: '2147483647' }, keys });
    mockRequest.mockResolvedValue({ ok: true, values: { auto_index_limit: '2147483647' }, keys });
    await expect(saveKnowledgeConfig('auto_index_limit', '99999999999')).resolves.toEqual({ auto_index_limit: '2147483647' });
    expect(mockRequest).toHaveBeenCalledWith('set-knowledge-config', ['auto_index_limit', '99999999999']);
    expect(queryClient.getQueryData(['knowledge-config'])).toEqual({ values: { auto_index_limit: '2147483647' }, keys });
  });

  it("throws the computer's reason", async () => {
    mockRequest.mockResolvedValue({ error: 'auto_index_limit takes a whole number' });
    await expect(saveKnowledgeConfig('auto_index_limit', 'x')).rejects.toThrow('auto_index_limit takes a whole number');
  });
});

describe('saveGlobalSettings', () => {
  it("gives back the computer's answer: the settings as it stored them", async () => {
    const answer = { ok: true, settings: { disabledHarnesses: ['codex'] } };
    mockRequest.mockResolvedValue(answer);
    await expect(saveGlobalSettings({ disabledHarnesses: ['claude', 'codex'] })).resolves.toEqual(answer);
  });
});

describe('saveGlobalSettings when the settings are not read again', () => {
  const info = { values: { appTheme: 'axiboard', accentColor: '#8088ff', preLaunchCmd: 'old', editorPrefs: { wrap: true, minimap: true } }, options: {} };
  const values = () => queryClient.getQueryData<typeof info>(['global-settings'])!.values;

  /** A tab showing the settings: their read is made again when a save asks for it. */
  const watch = (read: () => Promise<typeof info>) => {
    queryClient.setQueryData(['global-settings'], info);
    const observer = new QueryObserver(queryClient, { queryKey: ['global-settings'], queryFn: read, retry: false, staleTime: 60_000 });
    return observer.subscribe(() => {});
  };

  it('shows what the computer says it stored, for what was saved and nothing else', async () => {
    const stop = watch(() => Promise.reject(new Error('Not connected')));
    mockRequest.mockResolvedValue({ ok: true, settings: { preLaunchCmd: 'new', appTheme: 'other', editorPrefs: { wrap: false } } });
    await saveGlobalSettings({ preLaunchCmd: 'new ', editorPrefs: { wrap: false } });
    expect(values()).toEqual({ ...info.values, preLaunchCmd: 'new', editorPrefs: { wrap: false, minimap: true } });
    // Still to be read from the computer the next time.
    expect(queryClient.getQueryState(['global-settings'])?.isInvalidated).toBe(true);
    stop();
  });

  it('shows the default accent for one stored as none', async () => {
    queryClient.setQueryData(['global-settings'], { ...info, values: { ...info.values, accentColor: '#ff0000' } });
    mockRequest.mockResolvedValue({ ok: true, settings: { accentColor: null } });
    await saveGlobalSettings({ accentColor: null });
    expect(values().accentColor).toBe(ACCENT_DEFAULT);
  });

  it('shows both of two saves made close together', async () => {
    const reads: ((error: Error) => void)[] = [];
    const stop = watch(
      () =>
        new Promise((_resolve, reject) => {
          reads.push(reject);
        }),
    );
    mockRequest.mockImplementation(async (_method, params) => ({ ok: true, settings: params![0] }));
    const tick = () => new Promise((resolve) => setTimeout(resolve, 5));
    const first = saveGlobalSettings({ preLaunchCmd: 'new' });
    await tick();
    // Answered while the first one's read is on its way; then the link drops.
    const second = saveGlobalSettings({ appTheme: 'other' });
    await tick();
    reads.at(-1)!(new Error('Not connected'));
    await Promise.all([first, second]);
    expect(values()).toEqual({ ...info.values, preLaunchCmd: 'new', appTheme: 'other' });
    stop();
  });

  it('keeps the values read after the save', async () => {
    const stop = watch(() => Promise.resolve({ ...info, values: { ...info.values, preLaunchCmd: 'as read' } }));
    mockRequest.mockResolvedValue({ ok: true, settings: { preLaunchCmd: 'stored' } });
    await saveGlobalSettings({ preLaunchCmd: 'stored' });
    expect(values().preLaunchCmd).toBe('as read');
    stop();
  });

  it('adds nothing when the settings were never read', async () => {
    mockRequest.mockResolvedValue({ ok: true, settings: { preLaunchCmd: 'new' } });
    await saveGlobalSettings({ preLaunchCmd: 'new' });
    expect(queryClient.getQueryData(['global-settings'])).toBeUndefined();
  });
});

describe('saveKnowledgeConfig while a tab shows the settings', () => {
  it('reads them again after keeping the answer, which may be older than another save', async () => {
    const keys = { auto_index_limit: 'count' } as const;
    queryClient.setQueryData(['knowledge-config'], { values: { auto_index_limit: '1' }, keys });
    const read = jest.fn(() => Promise.resolve({ values: { auto_index_limit: '3' }, keys }));
    const stop = new QueryObserver(queryClient, { queryKey: ['knowledge-config'], queryFn: read, staleTime: 60_000 }).subscribe(() => {});
    mockRequest.mockResolvedValue({ ok: true, values: { auto_index_limit: '2' }, keys });
    await expect(saveKnowledgeConfig('auto_index_limit', '2')).resolves.toEqual({ auto_index_limit: '2' });
    expect(read).toHaveBeenCalledTimes(1);
    expect(queryClient.getQueryData(['knowledge-config'])).toEqual({ values: { auto_index_limit: '3' }, keys });
    stop();
  });
});
