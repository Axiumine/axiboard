// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { describe, expect, test } from 'vitest';
import { matchFiles } from './quick-open-match';

const files = ['src/view.ts', 'src/ChatView.tsx', 'view/index.ts', 'backend/prod_env.env', 'backend/.env', 'docs/my file.md', 'a/view.ts'].map((rel) => ({ folder: '/p', rel }));
const found = (query: string, limit?: number): string[] => matchFiles(files, query, limit).map((file) => file.rel);

describe('the files a query names', () => {
  test('the name first (whole, its start, a part of it), then the path; the shorter path before the longer', () => {
    expect(found('view.ts')).toEqual(['a/view.ts', 'src/view.ts', 'src/ChatView.tsx', 'view/index.ts']);
    expect(found('view')).toEqual(['a/view.ts', 'src/view.ts', 'src/ChatView.tsx', 'view/index.ts']);
    expect(found('.env')).toEqual(['backend/.env', 'backend/prod_env.env']);
  });

  test('letters in order are enough, upper and lower case are the same, and a path takes either slash', () => {
    expect(found('CVT')).toEqual(['src/ChatView.tsx', 'src/view.ts']);
    expect(found('prod env')).toEqual(['backend/prod_env.env']);
    expect(found('my file')).toEqual(['docs/my file.md']);
    expect(found('src\\view')).toEqual(['src/view.ts', 'src/ChatView.tsx']);
  });

  test('words are looked for one by one, in the name and then in the path', () => {
    const some = ['a/p_r_o_d_e_n_v.ts', 'backend/prod/x.env', 'backend/prod_env.env'].map((rel) => ({ folder: '/p', rel }));
    expect(matchFiles(some, 'env prod').map((file) => file.rel)).toEqual(['backend/prod_env.env', 'backend/prod/x.env']);
    expect(matchFiles(some, 'prod env').map((file) => file.rel)).toEqual(['backend/prod_env.env', 'backend/prod/x.env', 'a/p_r_o_d_e_n_v.ts']);
  });

  test('nothing typed or nothing alike gives nothing, and the list stops at its limit', () => {
    expect(found('  ')).toEqual([]);
    expect(found('zzz')).toEqual([]);
    expect(found('view', 2)).toEqual(['a/view.ts', 'src/view.ts']);
  });

  test('paths as long as each other come in alphabetical order', () => {
    expect(
      matchFiles(
        [
          { folder: '/p', rel: 'b/x.ts' },
          { folder: '/p', rel: 'a/x.ts' },
        ],
        'x.ts',
      ).map((file) => file.rel),
    ).toEqual(['a/x.ts', 'b/x.ts']);
  });
});
