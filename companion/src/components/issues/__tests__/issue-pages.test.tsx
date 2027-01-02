// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The pages of an issue of GitHub and of GitLab: what may be done to its texts and to the whole of it, what is asked
// before what cannot be undone, and what the computer is sent.
import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';

import { pressLabel, pressText, textsOf } from '@/activity/testing/press';
import { asked, desktop, newDesktop, settle, show, unmountAll } from '@/agents/testing/desktop';
import { IssueDetail } from '@/components/gitlab/IssueDetail';
import { heardAlerts } from '@/components/testing/alert';
import { skipLongTimers } from '@/components/testing/timers';
import type { IssueHead } from '@/gitlab/model';
import { setGitlabNotice } from '@/gitlab/queries';
import type { GithubIssueHead } from '@/issues/model';
import { setIssuesNotice } from '@/issues/queries';
import { githubIssue, githubMessage, gitlabIssue, gitlabMessage } from '@/issues/testing';
import { usePullDraft } from '@/pulls/queries';
import { GithubIssue } from '../GithubIssue';

const mockPushed = jest.fn<(to: { pathname: string; params: Record<string, string> }) => void>();
const mockBack = jest.fn<() => void>();
const mockCopied = jest.fn<(text: string) => void>();
const mockGone = jest.fn<(projectId: string, row: unknown, isGone: boolean) => void>();
let mockPrompt: { onSubmit: (text: string) => void; canSubmit?: (text: string) => boolean } | null = null;

jest.mock('@expo/vector-icons/Ionicons', () => ({ __esModule: true, default: () => null }));
jest.mock('expo-clipboard', () => ({ setStringAsync: async (text: string) => mockCopied(text) }));
jest.mock('expo-router', () => ({ Stack: { Screen: () => null }, router: { push: (to: never) => mockPushed(to), back: () => mockBack() } }));
jest.mock('@/store/connection', () => ({ ...jest.requireActual<typeof import('@/agents/testing/desktop')>('@/agents/testing/desktop').connection, onDesktopEvent: () => () => {} }));
jest.mock('@/git/chosen-remotes', () => ({ firstAge: () => ({}) }));
jest.mock('@/factory/mark-queries', () => ({ useFactoryMarks: () => null }));
jest.mock('@/factory/queries', () => ({ useFactorySend: () => ({ send: async () => {} }) }));
jest.mock('@/overview/gone-rows', () => ({ useGoneRow: (projectId: string, row: unknown, isGone: boolean) => mockGone(projectId, row, isGone) }));
jest.mock('@/components/project/useStartOnItem', () => ({ useStartOnItem: () => ({ start: null, sheet: null }) }));
jest.mock('@/layout/size', () => ({ useAreaWidth: () => 400 }));
jest.mock('@/components/PullRefresh', () => ({ usePullRefresh: () => undefined }));
jest.mock('@/components/pulls/PullRequestWebPage', () => ({ openInAppBrowser: () => {} }));
jest.mock('@/components/Sheet', () => jest.requireActual('@/components/testing/sheet'));
jest.mock('@/components/TextPrompt', () => ({
  TextPrompt: (props: { visible: boolean; onSubmit: (text: string) => void }) => {
    if (props.visible) mockPrompt = props;
    return null;
  },
}));
jest.mock('@/components/chat/ChatMarkdown', () => {
  const { createElement } = jest.requireActual<typeof import('react')>('react');
  const { Text } = jest.requireActual<typeof import('react-native')>('react-native');
  return { ChatMarkdown: ({ text }: { text: string }) => createElement(Text, null, text) };
});

const REF = { projectId: 'p', folder: '/code/widgets', remote: 'origin' };
const WHERE = { projectId: 'p', folder: '/code/widgets', remote: 'origin' };
const alerts = heardAlerts();
skipLongTimers();
/** The changes sent, without the remote each names. */
const sent = (method: string) => asked(method).map(([projectId, folder, params]) => (expect([projectId, folder, (params as { remote: string }).remote]).toEqual(['p', '/code/widgets', 'origin']), Object.fromEntries(Object.entries(params as object).filter(([key]) => key !== 'remote'))));
type Shown = Awaited<ReturnType<typeof show>>;
async function tap(page: Shown, ...labels: string[]): Promise<void> {
  for (const label of labels) {
    if (!(await pressText(page, label)) && !(await pressLabel(page, label))) throw new Error(`There is no "${label}" to tap: ${textsOf(page).join(' | ')}`);
    await settle();
  }
}

/** Taps the last text that says so: one of a sheet, when the page has the same words. */
async function tapLast(page: Shown, label: string): Promise<void> {
  const found = page.container.queryAll((node) => node.type === 'Text' && node.children.join('') === label && typeof node.props.onPress === 'function');
  await act(async () => {
    (found.at(-1)?.props.onPress as () => void)();
  });
}
/** Writes in the dialog that is open. */
async function write(text: string): Promise<void> {
  await act(async () => {
    mockPrompt?.onSubmit(text);
  });
  await settle();
}

beforeEach(() => {
  newDesktop();
  for (const mock of [mockPushed, mockBack, mockCopied, mockGone]) mock.mockClear();
  alerts.clear();
  mockPrompt = null;
  usePullDraft.setState({ drafts: {} });
  setIssuesNotice('p', null);
  setGitlabNotice('p', null);
});
afterEach(unmountAll);

describe('an issue of GitHub', () => {
  const comment = githubMessage('IC_1', { author: 'bob' });
  let head: GithubIssueHead;
  let items: object[];
  beforeEach(() => {
    head = githubIssue();
    items = [comment];
    desktop.answers['get-issue'] = () => ({ ok: true, number: 12, issue: head, timeline: { items, totalCount: items.length, hasNextPage: false, endCursor: null } });
    desktop.answers['edit-issue'] = () => ({ ok: true, message: 'Saved.' });
  });
  const open = () => show(<GithubIssue issueRef={REF} number={12} />);

  it('opens the description and a comment to be edited, each with its text', async () => {
    const page = await open();
    await tap(page, "More for ann's description", 'Edit');
    expect(mockPushed).toHaveBeenLastCalledWith({ pathname: '/issues/write', params: { ...WHERE, issueId: 'I_12', edit: 'I_12', draftKey: 'issue-edit:I_12' } });
    await tap(page, "More for bob's comment", 'Edit');
    expect(mockPushed).toHaveBeenLastCalledWith({ pathname: '/issues/write', params: { ...WHERE, issueId: 'I_12', edit: 'IC_1', draftKey: 'issue-edit:IC_1' } });
    expect(usePullDraft.getState().drafts).toEqual({ 'issue-edit:I_12': 'Text of I_12', 'issue-edit:IC_1': 'Text of IC_1' });
  });

  it('copies the link of a comment, hides it saying why, and deletes it only after a yes', async () => {
    const page = await open();
    await tap(page, "More for bob's comment");
    await tapLast(page, 'Copy link');
    expect(mockCopied).toHaveBeenCalledWith(comment.url);
    await tap(page, "More for bob's comment", 'Hide…');
    expect(textsOf(page)).toContain('Sheet: Hide the comment as…');
    await tap(page, 'Spam');
    await tap(page, "More for bob's comment", 'Delete…');
    expect(alerts.text).toBe('Delete this comment? It cannot be undone.');
    await alerts.answer('Cancel');
    expect(sent('edit-issue')).toEqual([{ kind: 'comment-hide', id: 'IC_1', reason: 'SPAM' }]);
    await alerts.answer('Delete');
    await settle();
    expect(sent('edit-issue')[1]).toEqual({ kind: 'comment-delete', type: 'issue', id: 'IC_1' });
  });

  it('shows a hidden comment here, or to everybody again', async () => {
    items = [githubMessage('IC_1', { author: 'bob', minimized: 'off_topic' })];
    const page = await open();
    expect(textsOf(page)).toContain('*This comment was hidden: off topic.*');
    await tap(page, 'Show it');
    expect(textsOf(page)).toContain('Text of IC_1');
    expect(textsOf(page)).not.toContain('Show it');
    await tap(page, "More for bob's comment", 'Show comment');
    expect(sent('edit-issue')).toEqual([{ kind: 'comment-unhide', id: 'IC_1' }]);
  });

  it('gives a reaction and takes it back, and says only what went wrong', async () => {
    items = [githubMessage('IC_1', { author: 'bob', reactions: [{ content: 'HEART', count: 2, mine: true }] })];
    const page = await open();
    await tap(page, '❤️ 2');
    await tap(page, 'Add a reaction', '👍  Thumbs up');
    expect(sent('edit-issue')).toEqual([
      { kind: 'unreact', subjectId: 'IC_1', content: 'HEART' },
      { kind: 'react', subjectId: 'I_12', content: 'THUMBS_UP' },
    ]);
    expect(textsOf(page)).not.toContain('Saved.');
    desktop.answers['edit-issue'] = () => ({ error: '' });
    await tap(page, '❤️ 2');
    expect(textsOf(page)).toContain('GitHub did not take the reaction.');
  });

  it('locks the conversation saying why, or for no reason, and pins the issue', async () => {
    const page = await open();
    await tap(page, 'More…', 'Lock conversation');
    expect(textsOf(page)).toContain('Sheet: Lock conversation');
    await tap(page, 'Too heated');
    await tap(page, 'More…', 'Lock conversation', 'No reason');
    await tap(page, 'More…', 'Pin issue');
    expect(sent('edit-issue')).toEqual([
      { kind: 'lock', issueId: 'I_12', reason: 'TOO_HEATED' },
      { kind: 'lock', issueId: 'I_12' },
      { kind: 'pin', issueId: 'I_12' },
    ]);
  });

  it('unlocks and unpins one that is locked and pinned', async () => {
    head = githubIssue({ locked: true, pinned: true });
    const page = await open();
    await tap(page, 'More…', 'Unlock conversation');
    await tap(page, 'More…', 'Unpin issue');
    expect(sent('edit-issue').map((params) => params.kind)).toEqual(['unlock', 'unpin']);
  });

  it('deletes the issue only after a yes, and goes back to the list', async () => {
    const page = await open();
    await tap(page, 'More…', 'Delete issue');
    expect(alerts.text).toBe('Delete issue #12? It goes from GitHub for good, with its comments.');
    expect(sent('edit-issue')).toEqual([]);
    desktop.answers['edit-issue'] = () => ({ error: 'Only a repository admin can delete an issue.' });
    await alerts.answer('Delete');
    await settle();
    expect(textsOf(page)).toContain('Only a repository admin can delete an issue.');
    expect(mockBack).not.toHaveBeenCalled();
    desktop.answers['edit-issue'] = () => ({ ok: true });
    await alerts.answer('Delete');
    await settle();
    expect(sent('edit-issue')[1]).toEqual({ kind: 'delete', issueId: 'I_12', confirmed: true });
    expect(mockBack).toHaveBeenCalledTimes(1);
    expect(mockGone).toHaveBeenLastCalledWith('p', { kind: 'issue', repoPath: '/code/widgets', id: 12 }, true);
  });

  it('offers nothing the account may not do', async () => {
    head = githubIssue({ message: githubMessage('I_12', { can: { update: false, delete: false, minimize: false, react: false } }), can: { update: false, close: false, reopen: false, react: false, label: false, delete: false, write: false } });
    items = [];
    const page = await open();
    expect(textsOf(page)).not.toContain('More…');
    await tap(page, "More for ann's description");
    expect(textsOf(page).slice(-1)).toEqual(['Copy link']);
  });

  it('opens the box of a comment, which may close the issue or open it again', async () => {
    await tap(await open(), 'Comment');
    expect(mockPushed).toHaveBeenLastCalledWith({ pathname: '/issues/write', params: { ...WHERE, issueId: 'I_12', draftKey: 'issue-comment:I_12', close: '1', reopen: '' } });
    await unmountAll();
    head = githubIssue({ state: 'CLOSED' });
    await tap(await open(), 'Comment');
    expect(mockPushed.mock.calls.at(-1)?.[0].params).toMatchObject({ close: '', reopen: '1' });
  });
});

describe('an issue of GitLab', () => {
  let head: IssueHead;
  let note: object;
  beforeEach(() => {
    head = gitlabIssue();
    note = gitlabMessage('31', { author: 'bob' });
    desktop.answers['get-gitlab-issue'] = () => ({ ok: true, number: 12, issue: head, timeline: { items: [note], totalCount: 1, nextPage: null } });
    desktop.answers['edit-gitlab-issue'] = () => ({ ok: true, message: 'Saved.' });
  });
  const open = () => show(<IssueDetail gitlabRef={REF} number={12} />);
  const METHOD = 'edit-gitlab-issue';

  it('opens the description and a note to be edited', async () => {
    const page = await open();
    await tap(page, "More for ann's description", 'Edit');
    expect(mockPushed.mock.calls.at(-1)?.[0]).toMatchObject({ pathname: '/gitlab/write', params: { ...WHERE, target: 'issue', number: '12', edit: 'description' } });
    await tap(page, "More for bob's comment");
    // GitLab hides no note.
    expect(textsOf(page)).not.toContain('Hide…');
    await tap(page, 'Edit');
    expect(mockPushed.mock.calls.at(-1)?.[0].params).toMatchObject({ edit: '31' });
    expect(Object.values(usePullDraft.getState().drafts)).toEqual(['Text of description', 'Text of 31']);
  });

  it('gives a reaction by its name, and takes it back by its own id', async () => {
    note = gitlabMessage('31', {
      author: 'bob',
      reactions: [
        { name: 'heart', count: 1, mine: true, mineId: '77', users: ['me'] },
        { name: 'eyes', count: 1, mine: false, mineId: null, users: ['bob'] },
      ],
    });
    const page = await open();
    await tap(page, '❤️ 1');
    await tap(page, '👀 1');
    await tap(page, 'Add a reaction', '🎉  Tada');
    expect(sent(METHOD)).toEqual([
      { kind: 'unreact', number: 12, awardId: 77, noteId: 31 },
      { kind: 'react', number: 12, name: 'eyes', noteId: 31 },
      { kind: 'react', number: 12, name: 'tada' },
    ]);
    desktop.answers[METHOD] = () => ({ error: '' });
    await tap(page, '👀 1');
    expect(textsOf(page)).toContain('GitLab did not take the reaction.');
  });

  it('deletes a note and the issue, each only after a yes', async () => {
    const page = await open();
    await tap(page, "More for bob's comment", 'Delete…');
    await alerts.answer('Delete');
    await settle();
    await tap(page, 'More…', 'Delete issue');
    expect(alerts.text).toBe('Delete issue #12? It goes from GitLab for good, with its comments.');
    expect(sent(METHOD)).toEqual([{ kind: 'comment-delete', number: 12, noteId: 31 }]);
    desktop.answers[METHOD] = () => ({ error: '' });
    await alerts.answer('Delete');
    await settle();
    expect(textsOf(page)).toContain('GitLab did not delete it.');
    expect(mockBack).not.toHaveBeenCalled();
    desktop.answers[METHOD] = () => ({ ok: true });
    await alerts.answer('Delete');
    await settle();
    expect(sent(METHOD).at(-1)).toEqual({ kind: 'delete', number: 12, confirmed: true });
    expect(mockBack).toHaveBeenCalledTimes(1);
  });

  it('locks and unlocks the discussion', async () => {
    await tap(await open(), 'More…', 'Lock discussion');
    await unmountAll();
    head = gitlabIssue({ locked: true });
    await tap(await open(), 'More…', 'Unlock discussion');
    expect(sent(METHOD)).toEqual([
      { kind: 'lock', number: 12 },
      { kind: 'unlock', number: 12 },
    ]);
  });

  it('sets the day it is due and takes it away, and takes no day that is not there', async () => {
    const page = await open();
    await tap(page, 'Due date: No due date');
    expect(['2027-02-28', '2027-02-30', '28/2/2027', ''].map((text) => mockPrompt?.canSubmit?.(text))).toEqual([true, false, false, false]);
    await write('2027-02-28');
    await unmountAll();
    head = gitlabIssue({ dueDate: '2027-02-28', weight: 3 });
    const due = await open();
    expect(textsOf(due)).toEqual(expect.arrayContaining(['2027-02-28', 'Weight', '3']));
    await tap(due, 'Due date: 2027-02-28');
    expect(mockPrompt?.canSubmit?.('')).toBe(true);
    await write('2027-02-28');
    await write('');
    expect(sent(METHOD)).toEqual([
      { kind: 'due-date', number: 12, dueDate: '2027-02-28' },
      { kind: 'due-date', number: 12 },
    ]);
  });

  it('makes it confidential and back', async () => {
    await tap(await open(), 'Turn on');
    await unmountAll();
    head = gitlabIssue({ confidential: true });
    const page = await open();
    expect(textsOf(page)).toContain("Only the project's members can see it");
    await tap(page, 'Turn off');
    expect(sent(METHOD)).toEqual([
      { kind: 'confidential', number: 12, confidential: true },
      { kind: 'confidential', number: 12, confidential: false },
    ]);
  });

  it('only shows what the account may not change', async () => {
    head = gitlabIssue({ can: { update: false, close: false, reopen: false, react: false, write: false, delete: false, comment: false } });
    const page = await open();
    expect(textsOf(page)).toEqual(expect.arrayContaining(['No due date', 'Not confidential']));
    for (const word of ['More…', 'Turn on', 'Comment']) expect(textsOf(page)).not.toContain(word);
  });

  it('opens the box of a comment, which may close the issue or open it again', async () => {
    await tap(await open(), 'Comment');
    expect(mockPushed.mock.calls.at(-1)?.[0].params).toMatchObject({ target: 'issue', close: '1', reopen: '' });
    await unmountAll();
    head = gitlabIssue({ state: 'CLOSED' });
    await tap(await open(), 'Comment');
    expect(mockPushed.mock.calls.at(-1)?.[0].params).toMatchObject({ close: '', reopen: '1' });
  });
});
