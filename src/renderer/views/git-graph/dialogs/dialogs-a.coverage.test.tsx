// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Git Graph's dialogs (dialogs.ts), first part, one table for the dialogs that run a Git action: each opened with the
// least it is given (every field it takes falls back), cancelled (the promise says null), and opened again with what
// it needs, the action failing: the dialog stays open and says why.
// Run: npx vitest run src/renderer/views/git-graph/dialogs/dialogs-a.coverage.test.tsx
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import * as dialogs from './dialogs';
import { first } from '../../../../../testing/must';
import { firstOf } from '../../../../../testing/git-graph/kit';

const flush = async () => {
  for (let i = 0; i < 60; i++) await Promise.resolve();
};

function setApi(answer: unknown): void {
  Object.assign(window, {
    api: {
      runGitGraphAction: () => Promise.resolve(answer),
    },
  });
}

const overlay = (): HTMLElement | null => document.querySelector('.gg-dialog-overlay');
const click = (selector: string): void => {
  first(document, selector).click();
};

/** The submit button, and the Continue of a confirmation the dialog asks first. */
async function submit(): Promise<void> {
  click('.gg-dialog-primary');
  await flush();
  const confirm = document.querySelector<HTMLElement>('.gg-confirm-overlay .gg-dialog-primary');
  if (confirm) {
    confirm.click();
    await flush();
  }
}

type Opener = (params: Record<string, unknown>) => Promise<unknown>;
const ctx = { projectId: 'p1', folderPath: '/work/shop', refresh: vi.fn() };
const RICH = {
  ...ctx,
  commitHash: 'a'.repeat(40),
  commitShortHash: 'aaaaaaa',
  name: 'feature',
  shortName: 'feature',
  oldName: 'old',
  localName: 'main',
  remote: 'origin',
  currentBranch: 'main',
  upstream: 'origin/main',
  upstreamLabel: 'origin/main',
  upstreamRefType: 'branch',
  ref: 'abc',
  refType: 'branch',
  stashRef: 'stash@{0}',
  stashLabel: 'WIP',
  relativePath: 'a.ts',
  parents: ['b'.repeat(40), 'c'.repeat(40)],
  defaultRemote: 'origin',
  remotes: [{ name: 'origin' }, { name: 'fork' }],
  remoteMatches: [{ name: 'origin' }],
  suggestedName: 'v1',
  tag: { name: 'v1' },
};

/** Every dialog that runs an action: its opener, what its fields need, and the button that submits. */
const TABLE: [string, Opener, Record<string, string>][] = [
  ['Add Tag', dialogs.gitGraphShowAddTagDialog, { '#gg-addtag-name': 'v1' }],
  ['Create Branch', dialogs.gitGraphShowCreateBranchDialog, { '#gg-createbranch-name': 'topic' }],
  ['Checkout Commit', dialogs.gitGraphShowCheckoutCommitDialog, {}],
  ['Cherry Pick', dialogs.gitGraphShowCherryPickDialog, {}],
  ['Revert', dialogs.gitGraphShowRevertDialog, {}],
  ['Drop Commit', dialogs.gitGraphShowDropCommitDialog, {}],
  ['Merge', dialogs.gitGraphShowMergeDialog, {}],
  ['Rebase', dialogs.gitGraphShowRebaseDialog, {}],
  ['Reset to Commit', dialogs.gitGraphShowResetToCommitDialog, {}],
  ['Stash Push', dialogs.gitGraphShowStashPushDialog, {}],
  ['Reset Uncommitted', dialogs.gitGraphShowResetUncommittedDialog, {}],
  ['Clean Untracked', dialogs.gitGraphShowCleanUntrackedDialog, {}],
  ['Rename Branch', dialogs.gitGraphShowRenameBranchDialog, { '#gg-renamebranch-name': 'renamed' }],
  ['Delete Branch', dialogs.gitGraphShowDeleteBranchDialog, {}],
  ['Push Branch', dialogs.gitGraphShowPushBranchDialog, {}],
  ['Checkout Remote Branch', dialogs.gitGraphShowCheckoutRemoteBranchDialog, {}],
  ['Delete Remote Branch', dialogs.gitGraphShowDeleteRemoteBranchDialog, {}],
  ['Fetch into Local Branch', dialogs.gitGraphShowFetchIntoLocalBranchDialog, {}],
  ['Pull Branch', dialogs.gitGraphShowPullBranchDialog, {}],
  ['Delete Tag', dialogs.gitGraphShowDeleteTagDialog, {}],
  ['Push Tag', dialogs.gitGraphShowPushTagDialog, {}],
  ['Apply Stash', dialogs.gitGraphShowApplyStashDialog, {}],
  ['Stash Create Branch', dialogs.gitGraphShowStashCreateBranchDialog, { '#gg-stashbranch-name': 'from-stash' }],
  ['Pop Stash', dialogs.gitGraphShowPopStashDialog, {}],
  ['Drop Stash', dialogs.gitGraphShowDropStashDialog, {}],
  ['Reset File to Revision', dialogs.gitGraphShowResetFileToRevisionDialog, {}],
];

beforeEach(() => {
  ctx.refresh.mockClear();
  setApi({ ok: true });
});
afterEach(() => {
  vi.restoreAllMocks();
  document.body.replaceChildren();
});

describe.each(TABLE)('%s', (_label, open, fields) => {
  test('opened with nothing, every field falls back, and Cancel says null', async () => {
    const done = open({});
    expect(overlay()).not.toBeNull();
    click('.gg-dialog-cancel');
    expect(await done).toBeNull();
    expect(overlay()).toBeNull();
  });

  test('when its action fails the dialog stays open and says why', async () => {
    setApi({ error: 'boom: refused' });
    const done = open({ ...RICH });
    for (const [selector, value] of Object.entries(fields)) firstOf(document, selector, HTMLInputElement).value = value;
    await submit();
    const error = document.querySelector<HTMLElement>('.gg-dialog-error');
    expect(overlay()).not.toBeNull();
    expect(error?.textContent ?? '').not.toBe('');
    expect(error?.hidden).toBe(false);
    click('.gg-dialog-cancel');
    expect(await done).toBeNull();
  });

  test('when its action works the dialog closes and gives the result', async () => {
    const done = open({ ...RICH });
    for (const [selector, value] of Object.entries(fields)) firstOf(document, selector, HTMLInputElement).value = value;
    await submit();
    expect(overlay()).toBeNull();
    expect(await done).toMatchObject({ ok: true });
    expect(ctx.refresh).toHaveBeenCalled();
  });
});
