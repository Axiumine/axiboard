// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The actions of a row of the Git Graph on a phone: what each asks, as the desktop's dialog does, and what the computer is told.
import { act, useEffect } from 'react';
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';

import { alerts, labelled, press, shows, tap, type, valueOf } from '@/agents/testing/knowledge-actions';
import { asked, desktop, newDesktop, settle, show, unmountAll } from '@/agents/testing/desktop';
import { textsOf } from '@/activity/testing/press';
import { rowActions, type GraphAction } from '@/git/actions';
import { useGraphActions, type GraphActions } from '../useGraphActions';

const mockPush = jest.fn();
const mockCopy = jest.fn(async (_text: string): Promise<boolean> => true);
jest.mock('expo-router', () => ({ router: { push: (to: unknown) => mockPush(to) } }));
jest.mock('expo-clipboard', () => ({ setStringAsync: (text: string) => mockCopy(text) }));
jest.mock('@expo/vector-icons/Ionicons', () => ({ __esModule: true, default: () => null }));
const mockListeners = new Set<(event: string, args: unknown[]) => void>();
jest.mock('@/store/connection', () => ({
  ...jest.requireActual<typeof import('@/agents/testing/desktop')>('@/agents/testing/desktop').connection,
  onDesktopEvent: (listener: (event: string, args: unknown[]) => void) => {
    mockListeners.add(listener);
    return () => mockListeners.delete(listener);
  },
}));
jest.mock('@/components/Sheet', () => jest.requireActual<typeof import('@/agents/testing/knowledge-actions')>('@/agents/testing/knowledge-actions').sheet);

const FOLDERS = ['/work/shop'];
const RUN = 'run-git-graph-action';
const row = { hash: 'abc1234def', shortHash: 'abc1234', parents: ['p1'], kind: 'commit' as const, subject: 'Fix login', refs: { heads: ['topic'], remotes: [{ remote: 'origin', name: 'dev' }], tags: [] } };

let actions: GraphActions;
let settled: string[];
let questions: ReturnType<typeof alerts>;
const onSettled = (folder: string) => void settled.push(folder);

function Host({ project }: { project: string }) {
  const given = useGraphActions(project, FOLDERS, onSettled);
  useEffect(() => {
    actions = given;
  });
  return given.sheet;
}

beforeEach(() => {
  newDesktop();
  settled = [];
  questions = alerts();
  desktop.answers[RUN] = () => ({ ok: true });
  desktop.answers['cancel-git-graph-action'] = () => ({ ok: true });
});
afterEach(async () => {
  await unmountAll();
  jest.restoreAllMocks();
});

const offered = (): GraphAction[] => rowActions(row, { currentBranch: 'main', remotes: ['origin', 'fork'], interactive: true });
const named = (label: string): GraphAction => {
  const found = offered().find((action) => action.label === label);
  if (!found) throw new Error(`No action ${label}`);
  return found;
};
/** Opens what an action asks. */
async function choose(action: GraphAction, project = 'p') {
  const screen = await show(<Host project={project} />);
  await act(async () => {
    actions.choose(action, FOLDERS[0]!, 'abc1234 · Fix login');
  });
  await settle();
  return screen;
}
/** What the computer was told to run: each action and its parameters. */
const ran = () => asked(RUN).map(([project, folder, actionId, params]) => (project === 'p' && folder === FOLDERS[0] ? [actionId, params] : null));

describe('the sheet of an action', () => {
  it('has the options of the desktop, and sends what is chosen', async () => {
    const screen = await choose(named('Merge topic into main…'));
    expect(textsOf(screen)).toEqual(expect.arrayContaining(['sheet: Merge into current branch main', 'abc1234 · Fix login', 'Create a new commit even if fast-forward is possible', 'Squash Commits', 'No Commit', 'Merge']));
    expect(shows(screen, 'Squash Message Format')).toBe(false);
    await tap(screen, 'Squash Commits');
    await tap(screen, 'Git SQUASH_MSG');
    await tap(screen, 'Merge');
    expect(ran()).toEqual([['merge', { ref: 'topic', refType: 'branch', remote: undefined, noFastForward: true, squash: true, noCommit: false, squashMessageFormat: 'git-squash-msg' }]]);
    expect(textsOf(screen)).toEqual([]);
    expect(settled).toEqual(FOLDERS);
  });

  it('says what is wrong with a name before the computer is asked', async () => {
    const screen = await choose(named('Check out origin/dev…'));
    expect(valueOf(screen, 'Name')).toBe('dev');
    await type(screen, 'Name', 'my dev');
    await tap(screen, 'Checkout Branch');
    expect(shows(screen, 'Name cannot contain a space or any of ~ ^ : ? * [ \\')).toBe(true);
    expect(ran()).toEqual([]);
    await type(screen, 'Name', 'mine');
    // The return key of the keyboard sends it too.
    const [field] = labelled(screen, 'Name');
    await act(async () => {
      (field!.props.onSubmitEditing as () => void)();
    });
    await settle();
    expect(ran()).toEqual([['checkoutRemoteBranch', { remote: 'origin', shortName: 'dev', name: 'mine' }]]);
  });

  it('pushes to each remote ticked, and asks before it replaces a branch there', async () => {
    const screen = await choose(named('Push topic…'));
    await tap(screen, 'fork');
    await tap(screen, 'Force With Lease');
    await tap(screen, 'Push Branch');
    expect(questions.last()).toMatchObject({ title: 'Are you sure?', message: expect.stringContaining('This replaces the branch on the remote with yours.') });
    await questions.answer('Cancel');
    expect(ran()).toEqual([]);
    expect(shows(screen, 'Push Branch')).toBe(true);
    await tap(screen, 'Push Branch');
    await questions.answer('Continue');
    expect(ran()).toEqual(['origin', 'fork'].map((remote) => ['pushBranch', { remotes: [remote], branch: 'topic', setUpstream: true, force: 'lease' }]));
    const again = await choose(named('Push topic…'));
    await tap(again, 'origin');
    await tap(again, 'Push Branch');
    expect(shows(again, 'Select at least one remote.')).toBe(true);
  });

  it('writes the message of an annotated tag alone', async () => {
    const screen = await choose(named('New tag here…'));
    expect(labelled(screen, 'Message')[0]!.props.editable).toBe(false);
    await tap(screen, 'Annotated');
    expect(labelled(screen, 'Message')[0]!.props.editable).toBe(true);
    await type(screen, 'Name', 'v1');
    await type(screen, 'Message', 'One');
    await tap(screen, 'Add Tag');
    expect(ran()).toEqual([['addTag', { name: 'v1', commit: row.hash, type: 'annotated', message: 'One' }]]);
  });

  it('stays open with the error, and is tried again', async () => {
    const answers = [{ error: 'CONFLICT' }, { ok: true }];
    desktop.answers[RUN] = () => answers.shift();
    const screen = await choose(named('Cherry Pick…'));
    await tap(screen, 'Cherry Pick');
    expect(shows(screen, 'CONFLICT')).toBe(true);
    await tap(screen, 'Cherry Pick');
    expect(textsOf(screen)).toEqual([]);
  });

  it('shows what the computer does, is hidden while it runs, and the failure is then a message', async () => {
    let end = (_answer: object) => {};
    desktop.answers[RUN] = () => new Promise((resolve) => (end = resolve));
    const screen = await choose(named('Pull origin/dev into main…'));
    await tap(screen, 'Pull');
    expect(actions.running).toMatchObject({ label: 'Pull origin/dev into main', actionId: 'pullBranch' });
    const tell = (told: object) =>
      act(async () => {
        for (const listener of mockListeners) listener('git-graph-action-progress', [told]);
        for (const listener of mockListeners) listener('another-event', []);
      });
    await tell({ folderPath: '/elsewhere', actionId: 'pullBranch', text: 'no' });
    await tell({ folderPath: FOLDERS[0], actionId: 'fetchRemote', text: 'no' });
    await tell({ folderPath: FOLDERS[0], actionId: 'pullBranch', text: 'Receiving objects: 40%' });
    expect(shows(screen, 'Receiving objects: 40%')).toBe(true);
    // Sent once, however many times it is pressed; what talks to a remote waits.
    expect(await press(screen, 'Receiving objects: 40%')).toBe(false);
    expect([actions.waits({ actionId: 'pushBranch' }), actions.waits({ actionId: 'merge' })]).toEqual([true, false]);
    await act(async () => {
      actions.choose(named('Push topic…'), FOLDERS[0]!, '');
    });
    await act(async () => {
      actions.run({ label: 'Fetch', actionId: 'fetchAllRemotes', params: {} }, FOLDERS[0]!);
    });
    expect(ran()).toHaveLength(1);
    await act(async () => {
      actions.stop();
    });
    expect(asked('cancel-git-graph-action')).toEqual([['p', FOLDERS[0], 'pullBranch']]);
    await tap(screen, 'Close sheet');
    expect(textsOf(screen)).toEqual([]);
    await act(async () => {
      end({ error: 'was cancelled' });
    });
    await settle();
    expect(questions.last()).toMatchObject({ title: 'Pull into current branch main', message: 'was cancelled' });
  });
});

describe('an action with nothing to fill', () => {
  it('asks in the words of the desktop, and runs after a yes', async () => {
    await choose(named('Drop this commit…'));
    expect(questions.last()).toMatchObject({ title: 'Drop Commit', message: 'Are you sure you want to drop commit abc1234? This cannot be undone.\n\nabc1234 · Fix login' });
    expect(questions.last()!.buttons.map(({ text, style }) => [text, style])).toEqual([
      ['Cancel', 'cancel'],
      ['Drop', 'destructive'],
    ]);
    desktop.answers[RUN] = () => ({ error: 'not on the current branch' });
    await questions.answer('Drop');
    expect(ran()).toEqual([['dropCommit', { commit: row.hash }]]);
    expect(questions.last()).toMatchObject({ title: 'Drop Commit', message: 'not on the current branch' });
    await choose(named('Revert…'));
    expect(questions.last()!.buttons[1]).toMatchObject({ text: 'Revert', style: 'default' });
  });

  it('runs at once when it asks nothing, and says why it did not', async () => {
    await choose(named('Check out topic'));
    expect(ran()).toEqual([['checkoutBranchImmediate', { name: 'topic' }]]);
    desktop.answers[RUN] = () => {
      throw new Error('The computer is not connected');
    };
    await choose(named('Check out topic'));
    expect(questions.last()).toMatchObject({ title: 'Check out topic', message: 'The computer is not connected' });
  });
});

it('is sent once by the return key too, and a stop that does not arrive is no error', async () => {
  desktop.answers[RUN] = () => new Promise(() => {});
  desktop.answers['cancel-git-graph-action'] = () => {
    throw new Error('lost');
  };
  const screen = await choose(named('Rename topic…'));
  await type(screen, 'New Name', 'subject');
  const send = async () => {
    await act(async () => {
      (labelled(screen, 'New Name')[0]!.props.onSubmitEditing as () => void)();
    });
    await settle();
  };
  await send();
  await send();
  await act(async () => {
    actions.stop();
  });
  expect(ran()).toEqual([['renameBranch', { oldName: 'topic', newName: 'subject' }]]);
  expect(questions.asked).toEqual([]);
});

it('an interactive rebase gives its command, to paste in a terminal of the repository', async () => {
  desktop.answers[RUN] = () => ({ ok: true, command: 'git rebase -i abc1234def' });
  desktop.answers['launch-session'] = () => ({ sessionId: 's1' });
  const rebase = async () => {
    const screen = await choose(named('Rebase main onto this commit…'));
    await tap(screen, 'Launch Interactive Rebase in new Terminal');
    await tap(screen, 'Rebase');
    expect(questions.last()).toMatchObject({ title: 'Interactive rebase', message: 'Run this in a terminal of the repository:\n\ngit rebase -i abc1234def' });
  };
  await rebase();
  expect(ran()).toEqual([['rebaseInteractive', { upstream: row.hash, refType: 'hash', remote: undefined }]]);
  mockCopy.mockRejectedValueOnce(new Error('no clipboard'));
  await questions.answer('Copy');
  expect([mockCopy.mock.calls, asked('launch-session')]).toEqual([[['git rebase -i abc1234def']], []]);
  await rebase();
  await questions.answer('Copy and open a terminal');
  expect(asked('launch-session')).toEqual([[{ mode: 'new', projectPath: FOLDERS[0], projectId: 'p', runtime: 'terminal' }]]);
  expect(mockPush).toHaveBeenCalledWith({ pathname: '/session/[id]', params: { id: 's1', tab: 'terminal' } });
});

it('a hard reset asks once more', async () => {
  const screen = await choose(named('Reset main to this commit…'));
  await tap(screen, 'Hard - Discard all changes');
  await tap(screen, 'Reset');
  expect(questions.last()!.message).toBe('This discards all uncommitted and committed changes since this point. Continue?');
  await questions.answer('Continue');
  expect(ran()).toEqual([['resetToCommit', { commit: row.hash, mode: 'hard' }]]);
});

it('a commit is checked out with no question once it was always accepted in that repository', async () => {
  const screen = await choose(named('Check out this commit…'));
  expect(shows(screen, 'Checking out a specific commit leaves the repository in a detached HEAD state.')).toBe(true);
  await tap(screen, 'Always Accept (skip this confirmation for the rest of the session)');
  await tap(screen, 'Checkout Commit');
  expect(textsOf(await choose(named('Check out this commit…')))).toEqual([]);
  expect(ran()).toHaveLength(2);
  expect(shows(await choose(named('Check out this commit…'), 'other'), 'Checkout Commit')).toBe(true);
});

it('another work on a repository has the same progress, and no answer is no error', async () => {
  await show(<Host project="p" />);
  await act(async () => {
    actions.track({ label: 'Pull', actionId: 'pullCurrentBranch', folder: FOLDERS[0]! }, async () => undefined);
  });
  await act(async () => {
    actions.stop();
  });
  expect([questions.asked, settled, asked('cancel-git-graph-action')]).toEqual([[], FOLDERS, []]);
});
