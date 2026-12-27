// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { beforeEach, describe, expect, it, jest } from '@jest/globals';

import { ignoreFolderQuestion } from '@axiboard/shared/git-change-actions';

import { ignorePaths } from '../stage-requests';

const mockRequest = jest.fn<(method: string, params?: unknown[]) => Promise<unknown>>();

jest.mock('@/store/connection', () => ({
  request: (method: string, params?: unknown[]) => mockRequest(method, params),
  useCapability: () => true,
}));

describe('adding to .gitignore', () => {
  beforeEach(() => {
    mockRequest.mockReset();
  });

  it('sends what it always sent, and has nothing to ask when the computer writes it', async () => {
    mockRequest.mockResolvedValue({ ok: true });
    await expect(ignorePaths('p', '/repo', ['a.log'], false)).resolves.toEqual([]);
    expect(mockRequest).toHaveBeenCalledWith('ignore-project-git-paths', ['p', '/repo', ['a.log'], false]);
  });

  it('gives back the whole folders to ask about, then names them', async () => {
    const folders = [
      { path: 'build/', files: 3 },
      { path: 'dist/', files: null },
    ];
    mockRequest.mockResolvedValue({ ok: false, code: 'FOLDER', error: 'whole folders', folders });
    await expect(ignorePaths('p', '/repo', ['build/', 'dist/'], false)).resolves.toEqual(folders);
    expect(ignoreFolderQuestion(folders)).toEqual({
      title: 'Ignore 2 whole folders?',
      detail: '“build/” (3 files now), “dist/” are whole folders: ignoring them hides everything in them and every file put there later.',
      confirm: 'Ignore Folders',
    });
    mockRequest.mockResolvedValue({ ok: true });
    await ignorePaths('p', '/repo', ['build/', 'dist/'], false, ['build/', 'dist/']);
    expect(mockRequest).toHaveBeenLastCalledWith('ignore-project-git-paths', ['p', '/repo', ['build/', 'dist/'], false, ['build/', 'dist/']]);
  });

  it('throws what the computer says, or that Git could not', async () => {
    mockRequest.mockResolvedValue({ error: 'This folder is not attached' });
    await expect(ignorePaths('p', '/repo', ['a'], true)).rejects.toThrow('This folder is not attached');
    mockRequest.mockResolvedValue(null);
    await expect(ignorePaths('p', '/repo', ['a'], true)).rejects.toThrow('Git could not add this to .gitignore');
  });
});
