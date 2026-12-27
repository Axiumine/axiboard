// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { describe, expect, it } from '@jest/globals';
import { listedAgain } from '../listed-again';

const listed = (extra: object) => ({ filePath: '/demo/a.md', filename: 'a.md', displayPath: '/demo', modified: null, exists: false, ...extra });
const away = listed({ unreachable: true });
const answer =
  (opened: ReturnType<typeof listed>[], pinned: ReturnType<typeof listed>[] = []) =>
  async () => ({
    data: { opened: opened.map((file) => ({ ...file, openedAt: '2026-01-01T00:00:00.000Z' })), pinned, pinnedProjects: [] },
  });

describe('a listed file the computer could not reach', () => {
  it('is as the computer lists it now, opened or pinned', async () => {
    expect(await listedAgain({ ...away, projectName: 'demo' }, answer([listed({ exists: true })]))).toMatchObject({ exists: true, unreachable: false, projectName: 'demo' });
    expect(await listedAgain(away, answer([], [listed({ unreachable: true })]))).toMatchObject({ exists: false, unreachable: true });
  });

  it('stays as it was when the lists no longer hold it, or could not be read', async () => {
    expect(await listedAgain(away, answer([]))).toBe(away);
    expect(await listedAgain(away, async () => ({}))).toBe(away);
  });
});
