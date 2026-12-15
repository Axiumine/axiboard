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

/** The click handler React holds for an element: callable once the dialog is gone, as a late event would. */
function handlerOf(el: Element): () => void {
  const entry = Object.entries(el as unknown as Record<string, unknown>).find(([name]) => name.startsWith('__reactProps$'));
  if (!entry) throw new Error('no props');
  return (entry[1] as { onClick: () => void }).onClick;
}

describe('the repository question', () => {
  test('an answer that comes after the question was answered is ignored', async () => {
    const answer = askRepoMode('/demo/repo', null);
    const worktree = handlerOf(document.querySelector('[data-mode="worktree"]') as Element);
    const cancel = handlerOf(document.querySelector('.add-project-cancel-btn') as Element);
    act(() => { worktree(); });
    act(() => { cancel(); });
    await expect(answer).resolves.toBe('worktree');
  });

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
