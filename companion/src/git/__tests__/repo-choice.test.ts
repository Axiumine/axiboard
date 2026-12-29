// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { describe, expect, it } from '@jest/globals';
import { repoColorMap } from '@axiboard/shared/repo-colors';

import { repoColors } from '../repo-choice';

describe('repoColors', () => {
  const project = { root: '/work/project', folders: [{ path: '/work/app' }, { path: '/work/lib' }] };

  it('gives each folder a color, the same as the desktop (repoColorMap over the folders in order)', () => {
    const colors = repoColors(project);
    expect(colors).toEqual({ ...repoColorMap(['/work/app', '/work/lib', '/work/project']) });
    expect(colors['/work/app']).not.toBe(colors['/work/lib']);
  });

  it("keeps a folder's color when paths are appended", () => {
    const base = repoColors(project);
    const more = repoColors(project, ['/work/nested']);
    expect(more['/work/app']).toBe(base['/work/app']);
    expect(more['/work/lib']).toBe(base['/work/lib']);
    expect(more['/work/nested']).toBeDefined();
  });

  it('copes with no folders', () => {
    expect(repoColors({ folders: [] })).toEqual({});
  });
});
