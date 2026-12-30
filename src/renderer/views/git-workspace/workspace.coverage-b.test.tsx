// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Git workspace helpers (workspace.ts) that draw no view: a diff in the editors' colours, the entry of the page
// and the confirm dialog. The views are in workspace.coverage.test.tsx.
import { afterEach, describe, expect, test, vi } from 'vitest';
import * as Parts from './GitWorkspaceParts';
import { gitChangesConfirm, gitDiffLines, installGitWorkspace, pageDeps } from './workspace';

afterEach(() => {
  vi.restoreAllMocks();
  Reflect.deleteProperty(window, 'cmHighlightLines');
  document.body.replaceChildren();
});

describe("a diff in the editors' colours", () => {
  const DIFF = ['diff --git a/a.js b/a.js', '--- a/a.js', '+++ b/a.js', '@@ -1,2 +1,3 @@', ' keep', '-gone', '+new', '+newer'].join('\n');
  const ADD_ONLY = ['@@ -0,0 +1,2 @@', '+one', '+two', '\\ No newline at end of file'].join('\n');

  test('a hunk that only adds has no old side to colour, and a highlighter that gives fewer lines leaves them empty', () => {
    const highlight = vi.fn((text: string) =>
      text
        .split('\n')
        .slice(0, 1)
        .map((l) => `<b>${l}</b>`),
    );
    Object.assign(window, { cmHighlightLines: highlight });
    const out = gitDiffLines(ADD_ONLY, { filename: 'a.js' });
    expect(out).toContain('<span class="git-diff-sign">+</span><b>one</b>');
    expect(out).toContain('<span class="git-diff-line code add"><span class="git-diff-sign">+</span></span>');
    expect(highlight).toHaveBeenCalledTimes(1);
  });

  test('both sides of a hunk are coloured as wholes, the context on the new side', () => {
    Object.assign(window, { cmHighlightLines: (text: string) => text.split('\n').map((l) => `<i>${l}</i>`) });
    const out = gitDiffLines(DIFF, { filename: 'a.js' });
    expect(out).toContain('<span class="git-diff-line code remove"><span class="git-diff-sign">-</span><i>gone</i></span>');
    expect(out).toContain('<span class="git-diff-line code"><span class="git-diff-sign"> </span><i>keep</i></span>');
    expect(out).toContain('<span class="git-diff-line header">');
  });
});

describe('the entry of the page', () => {
  test('has nothing to start', () => {
    expect(() => {
      installGitWorkspace();
    }).not.toThrow();
  });
});

describe('the confirm dialog', () => {
  const buttons = () => ({
    cancel: document.querySelector<HTMLButtonElement>('.add-project-cancel-btn'),
    confirm: document.querySelector<HTMLButtonElement>('.gg-dialog-primary-danger'),
  });

  test('Confirm answers yes, and takes the dialog away', async () => {
    const answer = gitChangesConfirm({ title: 'Discard?', detail: 'Gone for good', confirm: 'Discard' });
    expect(document.querySelector('.gg-confirm-dialog h3')?.textContent).toBe('Discard?');
    expect(document.activeElement).toBe(buttons().cancel);
    buttons().confirm?.click();
    await expect(answer).resolves.toBe(true);
    expect(document.querySelector('.gg-confirm-dialog')).toBeNull();
  });

  test('Cancel and Escape answer no, once; another key does nothing', async () => {
    const first = gitChangesConfirm({ title: 't', detail: 'd', confirm: 'c' });
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'a' }));
    expect(document.querySelector('.gg-confirm-dialog')).not.toBeNull();
    buttons().cancel?.click();
    await expect(first).resolves.toBe(false);
    const second = gitChangesConfirm({ title: 't', detail: 'd', confirm: 'c' });
    const escape = new KeyboardEvent('keydown', { key: 'Escape', cancelable: true });
    document.dispatchEvent(escape);
    await expect(second).resolves.toBe(false);
    expect(document.querySelector('.gg-confirm-dialog')).toBeNull();
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
  });

  test('a second answer to the same dialog is ignored', async () => {
    const close = vi.fn();
    const answers: ((value: boolean) => void)[] = [];
    vi.spyOn(Parts, 'openGitChangesConfirmDialog').mockImplementation((props) => {
      answers.push(props.onAnswer);
      return { close };
    });
    const answer = gitChangesConfirm({ title: 't', detail: 'd', confirm: 'c' });
    for (const value of [true, false]) answers[0]?.(value);
    await expect(answer).resolves.toBe(true);
    expect(close).toHaveBeenCalledTimes(1);
  });

  test('a page without a body has nobody to ask: no', async () => {
    const body = document.body;
    body.remove();
    try {
      await expect(gitChangesConfirm({ title: 't', detail: 'd', confirm: 'c' })).resolves.toBe(false);
    } finally {
      document.documentElement.appendChild(body);
    }
  });
});

test('before the wiring, what the views above the workspace give says it is not wired', () => {
  expect(() => pageDeps.gitGraphState('p1')).toThrow(ReferenceError);
});
