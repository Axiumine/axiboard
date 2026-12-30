// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Commit Staged Changes dialog (commit-dialog.tsx), second half: the dialog itself, with the form dialog
// stood in for by one that records what it was given.
// Run: npx vitest run src/renderer/views/git-changes/commit-dialog-b.coverage.test.tsx
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { openCommitDialog, registerCommitInputAction } from './commit-dialog';
import type { CommitInputContext, CommitResult } from './commit-dialog';
import { pageDeps } from './page-deps';
import { first, must } from '../../../../testing/must';
import { unchecked } from '../../../../testing/stand-in';
import { wireGitChanges } from '../../app/wire/git-changes';

wireGitChanges();

interface Config {
  title: string;
  bodyHtml: string;
  primaryLabel: string;
  modifierEnterOnly: boolean;
  canSubmit(): boolean;
  onBusyCancel(): unknown;
  onCancel(): void;
  onSubmit(): Promise<void>;
  onIdle(): void;
}
interface Opened {
  config: Config;
  dialog: HTMLElement;
  showError: ReturnType<typeof vi.fn>;
  close: ReturnType<typeof vi.fn>;
}

const tick = async () => {
  for (let i = 0; i < 6; i++) await new Promise((resolve) => setTimeout(resolve, 0));
};
const original = {
  open: pageDeps.gitGraphOpenDialog,
  toast: pageDeps.gitCommitToastStandIn,
  graph: pageDeps.gitGraphRefreshAfterCommit,
  changes: pageDeps.gitChangesRefreshAfterCommit,
};
let opened: Opened[];
let toasts: string[];
let refreshed: string[];
let builder: ((context: CommitInputContext) => Element | null | undefined) | null = null;
let n = 0;

registerCommitInputAction((context) => builder?.(context));

const REPO = { path: '/work/shop', git: true, branch: 'main', head: 'abc', changes: [{ path: 'a.ts', indexStatus: 'M' }] };

function setApi(extra: Record<string, unknown> = {}): { calls: unknown[][] } {
  const calls: unknown[][] = [];
  Object.assign(window, {
    api: {
      getProjectGitInfo: () => Promise.resolve({ ok: true, repositories: [REPO] }),
      runGitGraphAction: (...args: unknown[]) => {
        calls.push(['run', ...args]);
        return Promise.resolve({ ok: true, hash: 'abcdef123456', branch: 'main' });
      },
      cancelGitGraphAction: (...args: unknown[]) => {
        calls.push(['cancel', ...args]);
        return Promise.resolve();
      },
      ...extra,
    },
  });
  return { calls };
}

beforeEach(() => {
  opened = [];
  toasts = [];
  refreshed = [];
  builder = null;
  pageDeps.gitGraphOpenDialog = unchecked<typeof pageDeps.gitGraphOpenDialog>((config: Config) => {
    const dialog = document.createElement('div');
    const parsed = new DOMParser().parseFromString(`${config.bodyHtml}<button class="gg-dialog-primary">Commit</button>`, 'text/html');
    dialog.append(...parsed.body.childNodes);
    document.body.appendChild(dialog);
    const entry: Opened = { config, dialog, showError: vi.fn(), close: vi.fn() };
    opened.push(entry);
    return entry;
  });
  pageDeps.gitCommitToastStandIn = (text) => {
    toasts.push(text);
  };
  pageDeps.gitGraphRefreshAfterCommit = (id) => {
    refreshed.push(`graph:${id}`);
  };
  pageDeps.gitChangesRefreshAfterCommit = (id) => {
    refreshed.push(`changes:${id}`);
  };
});
afterEach(() => {
  Object.assign(pageDeps, {
    gitGraphOpenDialog: original.open,
    gitCommitToastStandIn: original.toast,
    gitGraphRefreshAfterCommit: original.graph,
    gitChangesRefreshAfterCommit: original.changes,
  });
  vi.restoreAllMocks();
  document.body.replaceChildren();
});

/** A dialog for a project of its own (the drafts are kept by project and folder). */
function open(repoPath = '/work/shop'): { done: Promise<CommitResult | null>; at: Opened; id: string; input: HTMLTextAreaElement; primary: HTMLButtonElement } {
  const id = `commit-b-${++n}`;
  const done = openCommitDialog({ projectId: id, repoPath });
  const at = unchecked<Opened>(opened.at(-1));
  const input = must(at.dialog.querySelector<HTMLTextAreaElement>('textarea'));
  const primary = must(at.dialog.querySelector<HTMLButtonElement>('.gg-dialog-primary'));
  return { done, at, id, input, primary };
}

const type = (input: HTMLTextAreaElement, text: string): void => {
  input.value = text;
  input.oninput?.(new InputEvent('input'));
};

test('the dialog names the folder, reads the repository, and shows its branch and what is staged', async () => {
  setApi();
  const { at, primary } = open();
  expect(at.config).toMatchObject({ title: 'Commit Staged Changes', primaryLabel: 'Commit', modifierEnterOnly: true });
  expect(at.dialog.className).toContain('git-commit-dialog');
  expect(at.dialog.querySelector('.git-commit-repo')?.textContent).toBe('shop');
  expect(at.dialog.querySelector('.git-commit-branch')?.textContent).toBe('Reading repository…');
  expect(primary.disabled).toBe(true);
  await tick();
  expect(at.dialog.querySelector('.git-commit-branch')?.textContent).toBe('Branch: main');
  expect(at.dialog.querySelector('.git-commit-count')?.textContent).toBe('1 staged file');
  expect(first(at.dialog, '.git-commit-detached').hidden).toBe(true);
  expect(at.dialog.querySelector('.git-commit-hint')?.textContent).toContain('Ctrl+Enter commits');
});

test('the commit key is the Command key on a Mac, and a folder name is its last part or the whole path', () => {
  setApi();
  const platform = vi.spyOn(navigator, 'platform', 'get');
  platform.mockReturnValue('MacIntel');
  expect(open('C:\\work\\shop\\').at.dialog.querySelector('.git-commit-hint')?.textContent).toContain('⌘+Enter commits');
  expect(open('C:\\work\\shop\\').at.dialog.querySelector('.git-commit-repo')?.textContent).toBe('shop');
  platform.mockReturnValue('');
  const root = open('/');
  expect(root.at.dialog.querySelector('.git-commit-hint')?.textContent).toContain('Ctrl+Enter commits');
  expect(root.at.dialog.querySelector('.git-commit-repo')?.textContent).toBe('/');
});

test('a dialog opened with nothing says which folder it has none of, and a failing read says why in the dialog', async () => {
  setApi({ getProjectGitInfo: () => Promise.resolve({ ok: false, error: 'not here' }) });
  void openCommitDialog();
  const at = unchecked<Opened>(opened.at(-1));
  expect(at.dialog.querySelector('.git-commit-repo')?.textContent).toBe('undefined');
  await tick();
  expect(at.showError).toHaveBeenCalledWith('not here');
  expect(at.dialog.querySelector('.git-commit-branch')?.textContent).toBe('');
});

test('a read that throws something that is not an Error says its message', async () => {
  setApi({ getProjectGitInfo: () => Promise.reject(Object.assign(new Error('x'), { message: 'from an object' })) });
  const { at } = open();
  await tick();
  expect(at.showError).toHaveBeenCalledWith('from an object');
  setApi({ getProjectGitInfo: () => ({ then: (_resolve: unknown, reject: (reason: unknown) => void) => reject({ message: 'plain object' }) }) });
  const second = open();
  await tick();
  expect(second.at.showError).toHaveBeenCalledWith('plain object');
});

test('a detached head is warned about, and the commit button wants staged files and a message', async () => {
  setApi({ getProjectGitInfo: () => Promise.resolve({ ok: true, repositories: [{ ...REPO, detached: true, head: 'abc' }] }) });
  const { at, input, primary } = open();
  await tick();
  const warning = first(at.dialog, '.git-commit-detached');
  expect(warning.hidden).toBe(false);
  expect(warning.textContent).toContain('HEAD is detached');
  expect(at.dialog.querySelector('.git-commit-branch')?.textContent).toBe('Branch: detached HEAD at abc');
  expect(at.config.canSubmit()).toBe(false);
  type(input, '  ');
  expect(primary.disabled).toBe(true);
  type(input, 'fix: it');
  expect(primary.disabled).toBe(false);
  expect(at.config.canSubmit()).toBe(true);
  at.config.onIdle();
  expect(primary.disabled).toBe(false);
});

test('nothing staged keeps the commit button off whatever is typed', async () => {
  setApi({ getProjectGitInfo: () => Promise.resolve({ ok: true, repositories: [{ ...REPO, changes: [] }] }) });
  const { at, input, primary } = open();
  await tick();
  type(input, 'fix: it');
  expect(primary.disabled).toBe(true);
  expect(at.dialog.querySelector('.git-commit-count')?.textContent).toBe('No staged files');
});

test('the message is kept for the folder until it is committed, and emptying it drops the draft', async () => {
  setApi();
  const first = open();
  type(first.input, 'wip');
  const again = openCommitDialog({ projectId: first.id, repoPath: '/work/shop' });
  const reopened = unchecked<Opened>(opened.at(-1));
  expect(must(reopened.dialog.querySelector<HTMLTextAreaElement>('textarea')).value).toBe('wip');
  type(must(reopened.dialog.querySelector<HTMLTextAreaElement>('textarea')), '');
  void openCommitDialog({ projectId: first.id, repoPath: '/work/shop' });
  expect(must(must(opened.at(-1)).dialog.querySelector<HTMLTextAreaElement>('textarea')).value).toBe('');
  reopened.config.onCancel();
  expect(await again).toBeNull();
});

test('a commit sends the message and the branch it expects, closes the dialog, says it was done, and resolves', async () => {
  const { calls } = setApi();
  const { at, input, done, id } = open();
  await tick();
  type(input, 'feat: add it');
  await at.config.onSubmit();
  expect(calls[0]).toEqual(['run', id, '/work/shop', 'commitStaged', { message: 'feat: add it', expectedBranch: 'main' }]);
  expect(refreshed).toEqual([`graph:${id}`, `changes:${id}`]);
  expect(at.close).toHaveBeenCalledTimes(1);
  expect(toasts).toEqual(['Committed abcdef12 to main: feat: add it']);
  expect(await done).toMatchObject({ ok: true, hash: 'abcdef123456' });
  // The draft is gone.
  void openCommitDialog({ projectId: id, repoPath: '/work/shop' });
  expect(must(must(opened.at(-1)).dialog.querySelector<HTMLTextAreaElement>('textarea')).value).toBe('');
});

test('on a detached head the commit expects HEAD, and with no branch name it expects none', async () => {
  const { calls } = setApi({ getProjectGitInfo: () => Promise.resolve({ ok: true, repositories: [{ ...REPO, detached: true }] }) });
  const detached = open();
  await tick();
  type(detached.input, 'one');
  await detached.at.config.onSubmit();
  expect(unchecked<{ expectedBranch?: string }>(calls[0]?.[4]).expectedBranch).toBe('HEAD');
  setApi({ getProjectGitInfo: () => Promise.resolve({ ok: true, repositories: [{ ...REPO, branch: '' }] }) });
  const first = open();
  await tick();
  type(first.input, 'two');
  const { calls: others } = setApi({ getProjectGitInfo: () => Promise.resolve({ ok: true, repositories: [{ ...REPO, branch: '' }] }) });
  await first.at.config.onSubmit();
  expect(unchecked<{ expectedBranch?: string }>(others[0]?.[4]).expectedBranch).toBeUndefined();
});

test("a commit that fails stays in the dialog with git's words and the message, and reads the repository again", async () => {
  for (const answer of [{ ok: false, error: 'hook failed' }, { error: 'hook failed' }, null]) {
    setApi({ runGitGraphAction: () => Promise.resolve(answer) });
    const { at, input, id } = open();
    await tick();
    type(input, 'feat: x');
    await expect(at.config.onSubmit()).rejects.toThrow(answer?.error ?? 'Git could not commit.');
    expect(refreshed.at(-1)).toBe(`changes:${id}`);
    expect(at.close).not.toHaveBeenCalled();
    expect(input.value).toBe('feat: x');
  }
  expect(toasts).toEqual([]);
});

test('a commit that throws is a failure, with the message of what was thrown', async () => {
  setApi({ runGitGraphAction: () => Promise.reject(new Error('socket closed')) });
  const { at, input } = open();
  await tick();
  type(input, 'feat: x');
  await expect(at.config.onSubmit()).rejects.toThrow('socket closed');
});

test('cancelling a commit under way asks main to stop it, and cancelling the dialog resolves null', async () => {
  const { calls } = setApi();
  const { at, done, id } = open();
  await at.config.onBusyCancel();
  expect(calls[0]).toEqual(['cancel', id, '/work/shop', 'commitStaged']);
  at.config.onCancel();
  expect(await done).toBeNull();
});

test('an input action may add an element to the dialog, draw into the slot itself, change the message, or fail', async () => {
  setApi();
  const context: { current: CommitInputContext | null } = { current: null };
  builder = (given) => {
    context.current = given;
    const button = document.createElement('button');
    button.id = 'extra';
    return button;
  };
  const withElement = open();
  expect(withElement.at.dialog.querySelector('.git-commit-input-actions #extra')).not.toBeNull();
  await tick();
  expect(await context.current?.ready).toMatchObject({ branch: 'main' });
  expect(context.current).toMatchObject({ projectId: withElement.id, repoPath: '/work/shop', input: withElement.input });
  context.current?.setMessage('set by the action');
  expect(withElement.input.value).toBe('set by the action');
  expect(context.current?.getMessage()).toBe('set by the action');
  expect(withElement.primary.disabled).toBe(false);
  context.current?.setMessage(null);
  expect(withElement.input.value).toBe('');
  builder = () => undefined;
  expect(open().at.dialog.querySelector('.git-commit-input-actions')?.children).toHaveLength(0);
  const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
  builder = () => {
    throw new Error('builder broke');
  };
  open();
  expect(error).toHaveBeenCalledWith('[git-commit] an input action failed', expect.any(Error));
});

test('a field that cannot place its caret still opens with the draft in it', () => {
  setApi();
  const original = HTMLTextAreaElement.prototype.setSelectionRange;
  Object.defineProperty(HTMLTextAreaElement.prototype, 'setSelectionRange', { value: undefined, configurable: true });
  try {
    const { input } = open();
    expect(input.value).toBe('');
  } finally {
    Object.defineProperty(HTMLTextAreaElement.prototype, 'setSelectionRange', { value: original, configurable: true });
  }
});
