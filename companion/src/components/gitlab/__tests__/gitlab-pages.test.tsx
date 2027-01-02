// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The lists and the pages of GitLab's merge requests, pipelines and jobs: what is asked of the computer, what is sent to
// it, and what is asked before what cannot be undone.
import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';

import { pressLabel, pressText, textsOf } from '@/activity/testing/press';
import { asked, desktop, newDesktop, settle, show, unmountAll } from '@/agents/testing/desktop';
import { heardAlerts } from '@/components/testing/alert';
import { skipLongTimers } from '@/components/testing/timers';
import type { JobRow, MergeRequestHead, MrTimelineItem } from '@/gitlab/model';
import { setGitlabNotice } from '@/gitlab/queries';
import { jobRow, mergeRequest, mrNote, pipelineRow } from '@/gitlab/testing';
import { usePullDraft } from '@/pulls/queries';
import { JobDetail } from '../JobDetail';
import { MergeRequestDetail } from '../MergeRequestDetail';
import { MergeRequestsList } from '../MergeRequestsList';
import { PipelineDetail } from '../PipelineDetail';
import { PipelinesList } from '../PipelinesList';

const mockPushed = jest.fn<(to: { pathname: string; params: Record<string, string> }) => void>();
const mockBack = jest.fn<() => void>();
const mockOpened = jest.fn<(url: string) => void>();
const mockGone = jest.fn<(projectId: string, row: unknown, isGone: boolean) => void>();
let mockMayLand = true;

jest.mock('@expo/vector-icons/Ionicons', () => ({ __esModule: true, default: () => null }));
jest.mock('expo-clipboard', () => ({}));
jest.mock('expo-router', () => ({ Stack: { Screen: () => null }, router: { push: (to: never) => mockPushed(to), back: () => mockBack() } }));
jest.mock('@/store/connection', () => ({ ...jest.requireActual<typeof import('@/agents/testing/desktop')>('@/agents/testing/desktop').connection, onDesktopEvent: () => () => {}, onComputerChange: () => () => {} }));
jest.mock('@/git/chosen-remotes', () => ({ firstAge: () => ({}) }));
jest.mock('@/agents/quality/useLandingGuard', () => ({ useLandingGuard: () => async () => mockMayLand }));
jest.mock('@/overview/gone-rows', () => ({ useGoneRow: (projectId: string, row: unknown, isGone: boolean) => mockGone(projectId, row, isGone) }));
jest.mock('@/components/project/useStartOnItem', () => ({ useStartOnItem: () => ({ start: null, sheet: null }) }));
jest.mock('@/downloads/DownloadButton', () => ({ DownloadButton: () => null }));
jest.mock('@/downloads/ci', () => ({ gitlabFile: () => null }));
jest.mock('@/layout/size', () => ({ useAreaWidth: () => 400 }));
jest.mock('@/components/PullRefresh', () => ({ usePullRefresh: () => undefined }));
jest.mock('@/components/pulls/PullRequestWebPage', () => ({ openInAppBrowser: (url: string) => mockOpened(url) }));
jest.mock('@/components/TextPrompt', () => ({ TextPrompt: () => null }));
jest.mock('@/components/git/DiffLines', () => ({ DiffLines: () => null }));
jest.mock('@/components/Sheet', () => jest.requireActual('@/components/testing/sheet'));
jest.mock('../PipelinesBar', () => ({ PipelinesBar: () => null }));
jest.mock('@/components/chat/ChatMarkdown', () => {
  const { createElement } = jest.requireActual<typeof import('react')>('react');
  const { Text } = jest.requireActual<typeof import('react-native')>('react-native');
  return { ChatMarkdown: ({ text }: { text: string }) => createElement(Text, null, text) };
});

const REF = { projectId: 'p', folder: '/code/widgets', remote: undefined };
const alerts = heardAlerts();
skipLongTimers();
type Shown = Awaited<ReturnType<typeof show>>;
async function tap(page: Shown, ...labels: string[]): Promise<void> {
  for (const label of labels) {
    if (!(await pressText(page, label)) && !(await pressLabel(page, label))) throw new Error(`There is no "${label}" to tap: ${textsOf(page).join(' | ')}`);
    await settle();
  }
}
async function search(list: Shown, name: string, text: string): Promise<void> {
  const field = () => list.container.queryAll((node) => node.type === 'TextInput' && node.props.accessibilityLabel === name)[0]!;
  await act(async () => {
    (field().props.onChangeText as (text: string) => void)(text);
  });
  await act(async () => {
    (field().props.onSubmitEditing as () => void)();
  });
  await settle();
}
const sent = (method: string) => asked(method).map((params) => params[2]);

beforeEach(() => {
  newDesktop();
  for (const mock of [mockPushed, mockBack, mockOpened, mockGone]) mock.mockClear();
  alerts.clear();
  mockMayLand = true;
  usePullDraft.setState({ drafts: {} });
  setGitlabNotice('p', null);
});
afterEach(unmountAll);

describe('the list of merge requests', () => {
  it('asks GitLab for what the chips, the search and the filters leave', async () => {
    desktop.answers['get-gitlab-merge-requests'] = () => ({ ok: true, items: [], nextPage: null, counts: { opened: 2, merged: 5, closed: 1, all: 8 } });
    desktop.answers['get-gitlab-merge-request-candidates'] = ([, , { kind }]) => ({ ok: true, items: kind === 'branches' ? [{ name: 'main' }] : [{ id: 1, username: 'ann' }] });
    const last = () => sent('get-gitlab-merge-requests').at(-1);
    const list = await show(<MergeRequestsList gitlabRef={REF} active />);
    expect(last()).toEqual({ state: 'opened', page: 1 });
    expect(textsOf(list)).toContain('No open merge requests.');
    await tap(list, 'Merged');
    await tap(list, 'Reviewer', 'Asked of nobody');
    await tap(list, 'Author', 'ann');
    await tap(list, 'Target branch', 'main');
    await tap(list, 'Draft', 'Ready only');
    await tap(list, 'Sort', 'Oldest');
    await search(list, 'Search merge requests', 'login');
    expect(last()).toEqual({ state: 'merged', page: 1, reviewer: 'None', author: 'ann', target: 'main', draft: 'no', sort: 'created-asc', search: 'login' });
    expect(textsOf(list)).toContain('No merge requests match. Change the search or the filters, or clear them.');
    await tap(list, 'Draft', 'Drafts and ready');
    await tap(list, 'Clear filter');
    // The order is not a filter: it stays, as on the computer.
    expect(last()).toEqual({ state: 'merged', page: 1, sort: 'created-asc' });
  });
});

describe('a merge request', () => {
  const METHOD = 'edit-gitlab-merge-request';
  let head: MergeRequestHead;
  let items: MrTimelineItem[];
  let parts: Record<string, object>;
  beforeEach(() => {
    head = mergeRequest();
    items = [
      { kind: 'note', id: 'a', discussionId: 'a', note: mrNote(31, { mine: true }) },
      { kind: 'thread', id: 'abc12345', resolvable: true, resolved: false, resolvedBy: null, resolvedAt: null, position: null, notes: [mrNote(32)] },
    ];
    parts = {};
    desktop.answers['get-gitlab-merge-request'] = ([, , { part }]) => (part === 'overview' ? { ok: true, part, head, approvals: null, timeline: { items, truncated: false, error: null }, me: 'ann' } : parts[part]);
    desktop.answers[METHOD] = () => ({ ok: true, message: 'Saved.' });
  });
  const open = () => show(<MergeRequestDetail gitlabRef={REF} iid={12} />);

  it('opens its description and a note of yours to be edited, and only copies the link of another', async () => {
    const page = await open();
    await tap(page, "More for ann's description", 'Edit');
    expect(mockPushed.mock.calls.at(-1)?.[0]).toMatchObject({ pathname: '/gitlab/write', params: { target: 'mr', number: '12', edit: 'description' } });
    // The two notes are bob's here: the first is the account's own.
    await tap(page, "More for bob's comment", 'Edit');
    expect(mockPushed.mock.calls.at(-1)?.[0].params).toMatchObject({ edit: '31' });
    expect(Object.values(usePullDraft.getState().drafts)).toEqual(['Text of the description', 'Text of 31']);
    // No reactions on a merge request's page, as on the desktop.
    expect(page.container.queryAll((node) => node.props.accessibilityLabel === 'Add a reaction')).toEqual([]);
  });

  it('deletes a note only after a yes', async () => {
    const page = await open();
    await tap(page, "More for bob's comment", 'Delete…');
    expect(alerts.text).toBe('Delete this comment? It cannot be undone.');
    expect(sent(METHOD)).toEqual([]);
    await alerts.answer('Delete');
    await settle();
    expect(sent(METHOD)).toEqual([{ kind: 'note-delete', iid: 12, noteId: 31, confirmed: true }]);
  });

  it('merges as was chosen, squashing or not, with or without its branch, when the guard lets it', async () => {
    const page = await open();
    await tap(page, 'Merge');
    expect(textsOf(page)).toEqual(expect.arrayContaining(['Sheet: Merge', 'Squash commits', 'Delete the source branch']));
    const stateOf = (name: string) => page.container.queryAll((node) => node.props.accessibilityLabel === name)[0]?.props.accessibilityState as { checked: boolean };
    const chosen = () => ['Squash commits', 'Delete the source branch'].map((name) => stateOf(name).checked);
    // What the merge request asks for is chosen at first.
    expect(chosen()).toEqual([true, false]);
    await tap(page, 'Squash commits', 'Delete the source branch');
    expect(chosen()).toEqual([false, true]);
    await pressLast(page, 'Merge');
    expect(sent(METHOD)).toEqual([{ kind: 'merge', iid: 12, sha: 'a'.repeat(40), squash: false, removeSourceBranch: true, whenPipelineSucceeds: false }]);
    mockMayLand = false;
    await tap(page, 'Merge');
    await pressLast(page, 'Merge');
    expect(sent(METHOD)).toHaveLength(1);
  });

  it('waits for the pipeline when it still runs', async () => {
    head = mergeRequest({ mergeability: { code: 'ci_still_running', text: 'The pipeline is running', tone: 'wait' } });
    const page = await open();
    await tap(page, 'Merge when it passes');
    await pressLast(page, 'Merge when it passes');
    expect(sent(METHOD)).toEqual([{ kind: 'merge', iid: 12, sha: 'a'.repeat(40), squash: true, removeSourceBranch: false, whenPipelineSucceeds: true }]);
  });

  it('merges nothing when the sheet is closed', async () => {
    const page = await open();
    await tap(page, 'Merge', 'Close the sheet');
    expect(textsOf(page)).not.toContain('Sheet: Merge');
    expect(sent(METHOD)).toEqual([]);
  });

  it('lists its commits, each on GitLab', async () => {
    const commit = { sha: 'c'.repeat(40), shortId: 'cccccccc', title: 'Fix the form', message: '', authorName: 'Ann', authoredAt: null, url: 'https://gitlab.example/acme/widgets/-/commit/c' };
    parts.commits = { ok: true, part: 'commits', commits: [commit, { ...commit, sha: 'd', title: 'Local one', url: null }], truncated: true };
    const page = await open();
    await tap(page, 'Commits', 'Fix the form');
    expect(mockOpened).toHaveBeenLastCalledWith(commit.url);
    expect(await pressText(page, 'Local one')).toBe(false);
    await tap(page, 'The rest is on GitLab');
    expect(mockOpened).toHaveBeenLastCalledWith(`${head.url}/commits`);
  });

  it('says when it has no commits, or why they could not be read', async () => {
    parts.commits = { ok: true, part: 'commits', commits: [], truncated: false };
    const page = await open();
    await tap(page, 'Commits');
    expect(textsOf(page)).toContain('No commits.');
    await unmountAll();
    parts.commits = { error: '' };
    const failed = await open();
    await tap(failed, 'Commits');
    expect(textsOf(failed)).toContain('The commits could not be read.');
  });

  it('opens the box of a comment, which may close it or open it again, and of a reply', async () => {
    const page = await open();
    await tap(page, 'Comment');
    expect(mockPushed.mock.calls.at(-1)?.[0].params).toMatchObject({ target: 'mr', close: '1', reopen: '' });
    await tap(page, 'Reply');
    expect(mockPushed.mock.calls.at(-1)?.[0].params).toMatchObject({ thread: 'abc12345' });
    await unmountAll();
    head = mergeRequest({ state: 'closed' });
    await tap(await open(), 'Comment');
    expect(mockPushed.mock.calls.at(-1)?.[0].params).toMatchObject({ close: '', reopen: '1' });
  });
});

/** Taps the last text that says so: the one of a sheet, when the page has the same words. */
async function pressLast(page: Shown, label: string): Promise<void> {
  type Fiber = { memoizedProps?: { onPress?: () => void }; return: Fiber | null };
  const text = page.container.queryAll((node) => node.type === 'Text' && node.children.join('') === label).at(-1);
  let at = text?.unstable_fiber as Fiber | null | undefined;
  while (at && typeof at.memoizedProps?.onPress !== 'function') at = at.return;
  await act(async () => {
    at?.memoizedProps?.onPress?.();
  });
  await settle();
}

describe('the pipelines', () => {
  it('are filtered by what is chosen and what is typed', async () => {
    desktop.answers['get-gitlab-pipelines'] = () => ({ ok: true, items: [], page: 1, nextPage: null });
    const last = () => sent('get-gitlab-pipelines').at(-1);
    const list = await show(<PipelinesList gitlabRef={REF} active />);
    expect(last()).toEqual({ page: 1 });
    expect(textsOf(list)).toContain('This project has no pipelines.');
    await tap(list, 'Status', 'Failed');
    await tap(list, 'Source', 'Merge request');
    await search(list, 'Branch or tag', 'v1.0');
    await search(list, 'Username', 'ann');
    expect(last()).toEqual({ page: 1, status: 'failed', source: 'merge_request_event', ref: 'v1.0', username: 'ann' });
    expect(textsOf(list)).toContain('No pipeline matches these filters.');
    await pressLabel(list, 'Clear branch or tag');
    await settle();
    await tap(list, 'Source', 'Any source');
    expect(last()).toEqual({ page: 1, status: 'failed', username: 'ann' });
    await tap(list, 'Clear filter');
    expect(textsOf(list)).toContain('This project has no pipelines.');
  });

  it('are deleted only after a yes, and then the list is back', async () => {
    desktop.answers['get-gitlab-pipeline'] = () => ({ ok: true, pipeline: pipelineRow(), stages: [], summary: null, variables: null });
    desktop.answers['edit-gitlab-pipelines'] = () => ({ error: '' });
    const page = await show(<PipelineDetail gitlabRef={REF} id={700} />);
    await tap(page, 'Delete the pipeline');
    expect(alerts.text).toBe('Are you sure you want to permanently delete pipeline #7, with its jobs, logs and artifacts? This cannot be undone.');
    expect(sent('edit-gitlab-pipelines')).toEqual([]);
    await alerts.answer('Yes, permanently delete this pipeline');
    await settle();
    expect(textsOf(page)).toContain('GitLab did not delete it.');
    expect(mockBack).not.toHaveBeenCalled();
    desktop.answers['edit-gitlab-pipelines'] = () => ({ ok: true, kind: 'delete-pipeline', message: 'The pipeline is deleted.' });
    await alerts.answer('Yes, permanently delete this pipeline');
    await settle();
    expect(sent('edit-gitlab-pipelines')[1]).toEqual({ kind: 'delete-pipeline', pipelineId: 700 });
    expect(mockBack).toHaveBeenCalledTimes(1);
    expect(mockGone).toHaveBeenLastCalledWith('p', { kind: 'run', repoPath: '/code/widgets', id: 700 }, true);
  });
});

describe('a job', () => {
  let job: JobRow;
  const open = () => show(<JobDetail gitlabRef={REF} id={55} />);
  beforeEach(() => {
    job = jobRow({
      hasArchive: true,
      artifactsExpireAt: '2020-01-01T00:00:00Z',
      artifacts: [
        { fileType: 'archive', filename: 'artifacts.zip', size: 2048 },
        { fileType: 'trace', filename: 'job.log', size: null },
      ],
    });
    desktop.answers['get-gitlab-job'] = () => ({ ok: true, job, commit: null, pipeline: null });
    desktop.answers['get-gitlab-job-log'] = () => ({ ok: true, text: '', truncated: false });
    desktop.answers['edit-gitlab-pipelines'] = () => ({ ok: true, kind: '', message: 'Done.' });
  });

  it('is erased, and its artifacts deleted, each only after a yes', async () => {
    const page = await open();
    expect(textsOf(page)).toEqual(expect.arrayContaining(['Artifacts', 'job.log · trace']));
    await tap(page, 'Erase');
    expect(alerts.text).toBe('This removes the log and the artifacts of the job. This cannot be undone.');
    await alerts.answer('Cancel');
    expect(sent('edit-gitlab-pipelines')).toEqual([]);
    await alerts.answer('Yes, erase this job');
    await settle();
    await tap(page, 'Delete the artifacts');
    expect(alerts.text).toBe('Delete the artifacts of build? They cannot be recovered.');
    await alerts.answer('Yes, delete the artifacts');
    await settle();
    expect(sent('edit-gitlab-pipelines')).toEqual([
      { kind: 'erase-job', jobId: 55 },
      { kind: 'delete-artifacts', jobId: 55 },
    ]);
  });

  it('has nothing to erase while it runs or once it was erased, and no artifacts where it left none', async () => {
    job = jobRow({ status: 'running' });
    expect(textsOf(await open())).not.toContain('Erase');
    await unmountAll();
    job = jobRow({ erasedAt: '2026-01-01T00:00:00Z' });
    const page = await open();
    expect(textsOf(page)).not.toContain('Erase');
    expect(textsOf(page)).not.toContain('Artifacts');
  });
});
