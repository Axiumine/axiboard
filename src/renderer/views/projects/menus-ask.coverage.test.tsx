// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The repository question of Attach folder (menus-ask.tsx): it answers once, whatever is pressed after the first answer.
import { act, fireEvent } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, test } from 'vitest';
import { setListEnv } from './list-env';
import type { ListEnv } from './list-env';
import { askRepoMode } from './menus-ask';

let restore: ListEnv;

beforeEach(() => {
  document.body.innerHTML = '';
  restore = setListEnv({ pathBasename: (path: string) => path.split('/').pop() ?? '' } as unknown as ListEnv);
});

afterEach(() => { setListEnv(restore); });

describe('the repository question', () => {
  test('a second press after the answer changes nothing', async () => {
    const answer = askRepoMode('/demo/repo', { branch: 'main' });
    const worktree = document.querySelector('[data-mode="worktree"]') as HTMLElement;
    const cancel = document.querySelector('.add-project-cancel-btn') as HTMLElement;
    act(() => { fireEvent.click(worktree); });
    act(() => { fireEvent.click(cancel); });
    await expect(answer).resolves.toBe('worktree');
    expect(document.querySelector('.np-ask-dialog')).toBeNull();
  });

  test('it names the branch of one repository, and counts several', async () => {
    const one = askRepoMode('/demo/repo', { branch: 'main' });
    expect(document.body.textContent).toContain('This is a git repository, on main.');
    act(() => { fireEvent.keyDown(document, { key: 'Escape' }); });
    await expect(one).resolves.toBeNull();

    const bare = askRepoMode('/demo/repo', null);
    expect(document.body.textContent).toContain('This is a git repository. How should');
    act(() => { fireEvent.click(document.querySelector('[data-mode="in-place"]') as HTMLElement); });
    await expect(bare).resolves.toBe('in-place');

    const several = askRepoMode(['/demo/a', '/demo/b'], undefined);
    expect(document.querySelector('h3')?.textContent).toBe('a, b');
    expect(document.body.textContent).toContain('These are 2 git repositories.');
    act(() => { fireEvent.click(document.querySelector('.add-project-cancel-btn') as HTMLElement); });
    await expect(several).resolves.toBeNull();
  });
});
