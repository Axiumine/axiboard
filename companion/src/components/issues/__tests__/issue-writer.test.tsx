// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The screens where a text of an issue is written, as they are opened from its page.
import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';

import { pressText, textsOf } from '@/activity/testing/press';
import { asked, desktop, newDesktop, settle, show, unmountAll } from '@/agents/testing/desktop';
import GitlabWriteScreen from '@/app/gitlab/write';
import GithubIssueWriteScreen from '@/app/issues/write';
import { skipLongTimers } from '@/components/testing/timers';
import { setPullDraft, usePullDraft } from '@/pulls/queries';

const mockBack = jest.fn<() => void>();
let mockParams: Record<string, string> = {};

jest.mock('@expo/vector-icons/Ionicons', () => ({ __esModule: true, default: () => null }));
jest.mock('expo-router', () => ({ Stack: { Screen: () => null }, router: { back: () => mockBack() }, useLocalSearchParams: () => mockParams }));
jest.mock('@/store/connection', () => ({ ...jest.requireActual<typeof import('@/agents/testing/desktop')>('@/agents/testing/desktop').connection, onDesktopEvent: () => () => {} }));
jest.mock('@/git/chosen-remotes', () => ({ firstAge: () => ({}) }));
jest.mock('@/layout/size', () => ({ useAreaWidth: () => 400 }));
jest.mock('@/components/pulls/PullRequestWebPage', () => ({ openInAppBrowser: () => {} }));
jest.mock('@/components/Sheet', () => ({ Sheet: () => null }));
jest.mock('@/components/chat/ChatMarkdown', () => ({ ChatMarkdown: () => null }));

skipLongTimers();
const WHERE = { projectId: 'p', folder: '/code/widgets', remote: '' };
const sent = (method: string) => asked(method).map((params) => params[2]);
type Shown = Awaited<ReturnType<typeof show>>;
const field = (screen: Shown) => screen.container.queryAll((node) => node.type === 'TextInput')[0]!;
async function write(screen: Shown, text: string): Promise<void> {
  await act(async () => {
    (field(screen).props.onChangeText as (text: string) => void)(text);
  });
}
async function tap(screen: Shown, label: string): Promise<void> {
  expect(await pressText(screen, label)).toBe(true);
  await settle();
}

beforeEach(() => {
  newDesktop();
  mockBack.mockClear();
  usePullDraft.setState({ drafts: {} });
  desktop.answers['edit-issue'] = () => ({ ok: true, message: 'Saved.' });
  desktop.answers['edit-gitlab-issue'] = () => ({ ok: true });
  desktop.answers['edit-gitlab-merge-request'] = () => ({ ok: true });
});
afterEach(unmountAll);

describe('on GitHub', () => {
  const open = (params: Record<string, string> = {}) => {
    mockParams = { ...WHERE, issueId: 'I_12', ...params };
    return show(<GithubIssueWriteScreen />);
  };

  it('changes the description, which may be left empty', async () => {
    setPullDraft('d', 'Old text');
    const screen = await open({ edit: 'I_12', draftKey: 'd' });
    expect(field(screen).props.value).toBe('Old text');
    await write(screen, '');
    await tap(screen, 'Update description');
    expect(sent('edit-issue')).toEqual([{ kind: 'body', issueId: 'I_12', body: '' }]);
    expect(mockBack).toHaveBeenCalledTimes(1);
    expect(usePullDraft.getState().drafts).toEqual({});
  });

  it('changes a comment, which may not, and keeps what is written as a draft', async () => {
    setPullDraft('d', 'Old text');
    const screen = await open({ edit: 'IC_1', draftKey: 'd' });
    await write(screen, ' ');
    await tap(screen, 'Update comment');
    expect(textsOf(screen)).toContain('Write something first.');
    await write(screen, 'New text');
    expect(usePullDraft.getState().drafts).toEqual({ d: 'New text' });
    desktop.answers['edit-issue'] = () => ({ error: 'GitHub is busy.' });
    await tap(screen, 'Update comment');
    expect(textsOf(screen)).toContain('GitHub is busy.');
    expect(usePullDraft.getState().drafts).toEqual({ d: 'New text' });
    expect(sent('edit-issue')).toEqual([{ kind: 'comment-edit', type: 'issue', id: 'IC_1', body: 'New text' }]);
  });

  it('closes the issue with a comment, or with none', async () => {
    const screen = await open({ close: '1', draftKey: 'd' });
    await tap(screen, 'Close as not planned');
    await write(screen, 'Not this year');
    await tap(screen, 'Close issue');
    expect(sent('edit-issue')).toEqual([
      { kind: 'close', issueId: 'I_12', reason: 'NOT_PLANNED' },
      { kind: 'comment', issueId: 'I_12', body: 'Not this year' },
      { kind: 'close', issueId: 'I_12', reason: 'COMPLETED' },
    ]);
  });

  it('does not write a comment twice when what came after it was refused', async () => {
    desktop.answers['edit-issue'] = ([, , { kind }]) => (kind === 'comment' ? { ok: true } : { error: '' });
    const screen = await open({ reopen: '1' });
    await write(screen, 'Again');
    await tap(screen, 'Reopen issue');
    expect(textsOf(screen)).toContain('GitHub did not take it.');
    await tap(screen, 'Reopen issue');
    expect(sent('edit-issue').map((params) => (params as { kind: string }).kind)).toEqual(['comment', 'reopen', 'reopen']);
  });

  it('sends nothing from a screen opened without a repository', async () => {
    mockParams = { projectId: '', folder: '', issueId: 'I_12', close: '1' };
    const screen = await show(<GithubIssueWriteScreen />);
    await write(screen, 'Hello');
    for (const label of ['Comment', 'Close issue']) expect(await pressText(screen, label)).toBe(false);
  });
});

describe('on GitLab', () => {
  const open = (params: Record<string, string>) => {
    mockParams = { ...WHERE, number: '12', ...params };
    return show(<GitlabWriteScreen />);
  };

  it('writes on an issue: a comment, with closing it, its description, a note', async () => {
    const screen = await open({ target: 'issue', close: '1' });
    await write(screen, 'Hello');
    await tap(screen, 'Comment');
    await tap(screen, 'Close issue');
    await unmountAll();
    const description = await open({ target: 'issue', edit: 'description' });
    await write(description, 'What happens');
    await tap(description, 'Update description');
    await unmountAll();
    const note = await open({ target: 'issue', edit: '31', reopen: '1' });
    await write(note, 'Fixed');
    await tap(note, 'Update comment');
    await unmountAll();
    await tap(await open({ target: 'issue', reopen: '1' }), 'Reopen issue');
    expect(sent('edit-gitlab-issue')).toEqual([
      { kind: 'comment', number: 12, body: 'Hello' },
      { kind: 'close', number: 12 },
      { kind: 'body', number: 12, body: 'What happens' },
      { kind: 'comment-edit', number: 12, noteId: 31, body: 'Fixed' },
      { kind: 'reopen', number: 12 },
    ]);
  });

  it('changes the texts of a merge request, and closes or opens it again with a comment', async () => {
    const description = await open({ target: 'mr', edit: 'description' });
    expect(field(description).props.placeholder).toBe('Describe the merge request');
    await write(description, 'What it does');
    await tap(description, 'Update description');
    await unmountAll();
    const note = await open({ target: 'mr', edit: '31' });
    await write(note, 'Fixed');
    await tap(note, 'Update comment');
    await unmountAll();
    const closing = await open({ target: 'mr', close: '1' });
    await write(closing, 'Not now');
    await tap(closing, 'Close merge request');
    await unmountAll();
    await tap(await open({ target: 'mr', reopen: '1' }), 'Reopen merge request');
    expect(sent('edit-gitlab-merge-request')).toEqual([
      { kind: 'description', iid: 12, description: 'What it does' },
      { kind: 'note-edit', iid: 12, noteId: 31, body: 'Fixed' },
      { kind: 'comment', iid: 12, body: 'Not now' },
      { kind: 'close', iid: 12 },
      { kind: 'reopen', iid: 12 },
    ]);
  });

  it('writes on a merge request: a comment, or a reply to a thread', async () => {
    const screen = await open({ target: 'mr' });
    await write(screen, 'Hello');
    await tap(screen, 'Comment');
    await unmountAll();
    const reply = await open({ target: 'mr', thread: 'abc' });
    await write(reply, 'Yes');
    desktop.answers['edit-gitlab-merge-request'] = () => ({ error: '' });
    await tap(reply, 'Reply');
    expect(textsOf(reply)).toContain('GitLab did not take it.');
    expect(sent('edit-gitlab-merge-request')).toEqual([
      { kind: 'comment', iid: 12, body: 'Hello' },
      { kind: 'reply', iid: 12, discussionId: 'abc', body: 'Yes' },
    ]);
    await unmountAll();
    mockParams = { target: 'mr', number: '12' };
    const lost = await show(<GitlabWriteScreen />);
    await write(lost, 'Hello');
    expect(await pressText(lost, 'Comment')).toBe(false);
    await unmountAll();
    mockParams = { target: 'mr', number: '12', thread: 'abc' };
    const noReply = await show(<GitlabWriteScreen />);
    await write(noReply, 'Hello');
    expect(await pressText(noReply, 'Reply')).toBe(false);
  });
});
