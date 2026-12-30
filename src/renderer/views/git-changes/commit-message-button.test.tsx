// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Write commit message button (commit-message-button.tsx), React now: was
// test/git-commit-message-button.test.js over a fake page; the same tests, in
// jsdom, read the button the dialog's slot shows.
// Run: npx vitest run src/renderer/views/git-changes/commit-message-button.test.tsx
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

interface FakeInput {
  value: string;
  disabled: boolean;
  isConnected: boolean;
  selected: boolean;
  caret?: number[];
  focus(): void;
  select(): void;
  setSelectionRange(start: number, end: number): void;
}
interface SetupOptions {
  staged?: string[] | null;
  answer?: Record<string, unknown>;
  value?: string;
  execCommand?: (input: FakeInput, command: string, ui: boolean, text: string) => boolean;
}

afterEach(() => {
  document.body.replaceChildren();
  delete (document as { execCommand?: unknown }).execCommand;
});

/** The button as the commit dialog builds it, with its context and the page. */
function setup({ staged = ['a.js'], answer = { ok: true, empty: false, message: 'fix: update a.js' }, value = '', execCommand }: SetupOptions = {}) {
  const calls: unknown[][] = [];
  const input: FakeInput = {
    value,
    disabled: false,
    isConnected: true,
    selected: false,
    focus() {},
    select() {
      this.selected = true;
    },
    setSelectionRange(start, end) {
      this.caret = [start, end];
    },
  };
  const slot = document.createElement('span');
  document.body.appendChild(slot);
  const context = unchecked<CommitInputContext>({
    projectId: 'p',
    repoPath: '/r',
    input,
    slot,
    ready: Promise.resolve(staged === null ? null : { stagedFiles: staged }),
    getMessage: () => input.value,
    setMessage(text: string) {
      calls.push(['set', text]);
      input.value = text;
    },
  });
  Object.assign(window, {
    api: {
      getProjectGitCommitMessage: async (...args: unknown[]) => {
        calls.push(['generate', ...args]);
        return answer;
      },
    },
    ICONS: { sparkle: () => '<svg></svg>' },
  });
  (document as { execCommand?: unknown }).execCommand = execCommand ? (...args: [string, boolean, string]) => execCommand(input, ...args) : undefined;
  const returned = gitCommitGenerateButton(context);
  const button = () => must(slot.querySelector<HTMLButtonElement>('button'));
  const toasts = () => [...document.querySelectorAll('.git-commit-toast')].map((t) => t.textContent);
  return {
    returned,
    get element() {
      return button();
    },
    input,
    calls,
    toasts,
    click: async () => {
      button().click();
      await tick();
    },
  };
}

test('the commit dialog gets an icon button, off until something is known to be staged', async () => {
  const ui = setup();
  expect(ui.returned).toBe(null);
  expect(ui.element.type).toBe('button');
  expect(ui.element.getAttribute('aria-label')).toBe('Write commit message');
  expect(ui.element.disabled).toBe(true);
  await tick();
  expect(ui.element.disabled).toBe(false);
  expect(ui.element.title).toMatch(/no AI/);
});

test('with nothing staged the button is off and says why', async () => {
  const ui = setup({ staged: [] });
  await tick();
  expect(ui.element.disabled).toBe(true);
  expect(ui.element.title).toBe('Nothing is staged');

  const unread = setup({ staged: null });
  await tick();
  expect(unread.element.disabled).toBe(true);
  expect(unread.element.title).toBe('The repository could not be read');
});

test('a click types the message over what is there, as an edit the field can undo', async () => {
  const commands: unknown[][] = [];
  const ui = setup({
    value: 'my own words',
    execCommand: (input, command, _ui, text) => {
      commands.push([command, input.selected, text]);
      input.value = text;
      return true;
    },
  });
  await tick();
  await ui.click();
  expect(ui.calls, 'typed in, not set: setMessage would drop the undo').toEqual([['generate', 'p', '/r']]);
  expect(commands).toEqual([['insertText', true, 'fix: update a.js']]);
  expect(ui.input.value).toBe('fix: update a.js');
  expect(ui.input.caret).toEqual([0, 0]);
});

test('a message already there is not typed again, and its subject comes into view', async () => {
  const ui = setup({ value: 'fix: update a.js' });
  await tick();
  await ui.click();
  expect(ui.calls).toEqual([['generate', 'p', '/r']]);
  expect(ui.input.caret).toEqual([0, 0]);
});

test('where the text cannot be typed in, the dialog sets it', async () => {
  const ui = setup();
  await tick();
  await ui.click();
  expect(ui.calls.at(-1)).toEqual(['set', 'fix: update a.js']);
});

test('nothing staged after all turns the button off and leaves the message', async () => {
  const ui = setup({ value: 'kept', answer: { ok: true, empty: true } });
  await tick();
  await ui.click();
  expect(ui.input.value).toBe('kept');
  expect(ui.element.disabled).toBe(true);
  expect(ui.element.title).toBe('Nothing is staged');
});

test('a failure is said and the message stays', async () => {
  const ui = setup({ value: 'kept', answer: { error: 'not a git repository' } });
  await tick();
  await ui.click();
  expect(ui.input.value).toBe('kept');
  expect(ui.toasts()).toEqual(['not a git repository']);
});

test('a commit started or a dialog closed meanwhile is left alone', async () => {
  for (const change of [{ disabled: true }, { isConnected: false }]) {
    const ui = setup({ value: 'kept' });
    await tick();
    const button = ui.element;
    button.click();
    Object.assign(ui.input, change);
    await tick();
    expect(ui.input.value).toBe('kept');
    expect(ui.element.disabled).toBe(false);
  }
});
