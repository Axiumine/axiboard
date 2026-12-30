// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Write commit message button, the cases commit-message-button.test.tsx leaves out: no API, a button
// replaced before it is ready, a second click while the first is written, a call that fails, no error text.
// Run: npx vitest run src/renderer/views/git-changes/commit-message-button.coverage.test.tsx
import { afterEach, expect, test } from 'vitest';
import { gitCommitGenerateButton } from './commit-message-button';
import type { CommitInputContext } from './commit-dialog';
import { must } from '../../../../testing/must';
import { unchecked } from '../../../../testing/stand-in';
import { wireGitChanges } from '../../app/wire/git-changes';

wireGitChanges();

const tick = async () => {
  for (let i = 0; i < 4; i++) await new Promise((resolve) => setTimeout(resolve, 0));
};

afterEach(() => {
  for (const toast of document.querySelectorAll('.git-commit-toast')) unchecked<HTMLElement>(toast).click();
  document.body.replaceChildren();
});

/** A dialog's context over a field, its slot and the staged files it reads. */
function context(): { ctx: CommitInputContext; slot: HTMLElement; input: HTMLInputElement } {
  const input = document.createElement('input');
  document.body.appendChild(input);
  const slot = document.createElement('span');
  document.body.appendChild(slot);
  const ctx = unchecked<CommitInputContext>({
    projectId: 'p',
    repoPath: '/r',
    input,
    slot,
    ready: Promise.resolve({ stagedFiles: ['a.js'] }),
    getMessage: () => input.value,
    setMessage(text: string) {
      input.value = text;
    },
  });
  return { ctx, slot, input };
}

function setApi(getProjectGitCommitMessage?: (...args: unknown[]) => unknown): void {
  Object.assign(window, { api: { getProjectGitCommitMessage }, ICONS: { sparkle: () => '<svg></svg>' } });
}

const toasts = () => [...document.querySelectorAll('.git-commit-toast')].map((t) => t.textContent);

test('without the commit message call in the API no button is added', () => {
  setApi();
  const { ctx, slot } = context();
  expect(gitCommitGenerateButton(ctx)).toBeNull();
  expect(slot.querySelector('button')).toBeNull();
});

test('a dialog opened before the previous button was ready takes the first one away', async () => {
  setApi(() => Promise.resolve({ ok: true, message: 'x' }));
  const first = context();
  const second = context();
  gitCommitGenerateButton(first.ctx);
  gitCommitGenerateButton(second.ctx);
  await tick();
  expect(first.slot.querySelector('button')).toBeNull();
  expect(must(second.slot.querySelector<HTMLButtonElement>('button')).disabled).toBe(false);
});

test('a second click while the message is being written does not ask again', async () => {
  const asked: unknown[][] = [];
  let answer: (value: unknown) => void = () => {};
  setApi((...args) => {
    asked.push(args);
    return new Promise((resolve) => {
      answer = resolve;
    });
  });
  const { ctx, slot, input } = context();
  gitCommitGenerateButton(ctx);
  await tick();
  const button = must(slot.querySelector<HTMLButtonElement>('button'));
  button.click();
  button.click();
  await tick();
  expect(asked).toEqual([['p', '/r']]);
  answer({ ok: true, message: 'feat: done' });
  await tick();
  expect(input.value).toBe('feat: done');
});

test('a call that throws an Error says its message', async () => {
  setApi(() => Promise.reject(new Error('git is gone')));
  const { ctx, slot } = context();
  gitCommitGenerateButton(ctx);
  await tick();
  must(slot.querySelector<HTMLButtonElement>('button')).click();
  await tick();
  expect(toasts()).toEqual(['git is gone']);
});

test('a call that rejects with something that is not an Error says its message field', async () => {
  // A rejection that is not an Error: a thenable, so that no Promise.reject carries it.
  const notAnError = { then: (_resolve: unknown, reject: (reason: unknown) => void) => reject({ message: 'plain object' }) };
  setApi(() => notAnError);
  const { ctx, slot } = context();
  gitCommitGenerateButton(ctx);
  await tick();
  must(slot.querySelector<HTMLButtonElement>('button')).click();
  await tick();
  expect(toasts()).toEqual(['plain object']);
});

test('a failed answer with no error text, or no answer, says the staged changes could not be read', async () => {
  for (const answer of [{ ok: false }, null]) {
    setApi(() => Promise.resolve(answer));
    const { ctx, slot } = context();
    gitCommitGenerateButton(ctx);
    await tick();
    must(slot.querySelector<HTMLButtonElement>('button')).click();
    await tick();
    expect(toasts()).toEqual(['Could not read the staged changes.']);
    for (const toast of document.querySelectorAll('.git-commit-toast')) unchecked<HTMLElement>(toast).click();
  }
});
