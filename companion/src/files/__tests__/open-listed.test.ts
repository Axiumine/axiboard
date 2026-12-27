// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { beforeEach, describe, expect, it, jest } from '@jest/globals';

import { listedFileHref } from '../open-listed';

const mockRequest = jest.fn<(method: string, params?: unknown[]) => Promise<unknown>>();
jest.mock('@/store/connection', () => ({ request: (method: string, params?: unknown[]) => mockRequest(method, params) }));

beforeEach(() => {
  mockRequest.mockReset();
});

describe('a row of the Files tab', () => {
  it('a file inside a project opens as a project file', async () => {
    mockRequest.mockResolvedValue({ ok: true, root: '/p', relativePath: 'docs/a.md', type: 'file' });
    expect(await listedFileHref('/p/docs/a.md')).toEqual({ pathname: '/file', params: { root: '/p', path: 'docs/a.md' } });
    expect(mockRequest).toHaveBeenCalledWith('locate-file', ['/p/docs/a.md']);
  });

  it('a file outside the projects opens as a listed file', async () => {
    mockRequest.mockResolvedValue({ ok: false, error: 'Not in a folder the phone can read' });
    expect(await listedFileHref('/n/notes.md')).toEqual({ pathname: '/file', params: { listed: '/n/notes.md' } });
  });

  it('a computer that cannot locate files opens it as a listed file', async () => {
    mockRequest.mockRejectedValue(new Error('Not available on this desktop: locate-file'));
    expect(await listedFileHref('/n/notes.md')).toEqual({ pathname: '/file', params: { listed: '/n/notes.md' } });
  });
});
