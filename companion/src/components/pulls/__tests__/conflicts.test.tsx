// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The conflicts of a pull request on a device: how they are opened, chosen one by one, committed and pushed after a yes,
// and given to a session.
import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';

import { pressLabel, pressText, textsOf } from '@/activity/testing/press';
import { asked, desktop, newDesktop, settle, show, unmountAll } from '@/agents/testing/desktop';
import ConflictsScreen from '@/app/pulls/conflicts';
import type { StartRequest } from '@/components/project/StartSheet';
import { heardAlerts } from '@/components/testing/alert';
import type { ConflictsOf } from '@/pulls/conflicts';
import { queryClient } from '@/remote/query';
import type { ConflictBlock, ConflictFile, Conflicts } from '@axiboard/shared/remote/dto-conflicts';
import { PullConflicts } from '../PullConflicts';

const mockPushed = jest.fn<(to: { pathname: string; params: Record<string, string> }) => void>();
let mockParams: Record<string, string> = {};

jest.mock('@expo/vector-icons/Ionicons', () => ({ __esModule: true, default: () => null }));
jest.mock('expo-router', () => ({ Stack: { Screen: () => null }, router: { push: (to: never) => mockPushed(to) }, useLocalSearchParams: () => mockParams }));
jest.mock('@/components/Sheet', () => ({ Sheet: () => null }));
jest.mock('@/store/connection', () => {
  const changes = new Set<() => void>();
  return { ...jest.requireActual<typeof import('@/agents/testing/desktop')>('@/agents/testing/desktop').connection, onComputerChange: (listener: () => void) => changes.add(listener), changes };
});

const READ = 'get-pull-conflicts';
const PUSH = 'resolve-pull-conflicts';
const OF: ConflictsOf = { projectId: 'p', folder: '/code/widgets', forge: 'github', remote: 'origin', number: 7, base: 'main', branch: 'fix' };
const ASK = { forge: 'github', remote: 'origin', number: 7, base: 'main' };
const alerts = heardAlerts();

const block = (line: number, more: Partial<ConflictBlock> = {}): ConflictBlock => ({ line, before: ['above'], ours: [`main ${line}`], base: null, theirs: [`fix ${line}`], after: ['below'], ...more });
const file = (path: string, more: Partial<ConflictFile> = {}): ConflictFile => ({ path, messages: [], blocks: [], ...more });
const text = (path: string, lines: number[], more: Partial<ConflictFile> = {}) => file(path, { blocks: lines.map((line) => block(line)), resolve: 'blocks', editable: true, ...more });
let found: Conflicts;
const commits = (letter: string) => ({ base: 'a'.repeat(40), head: letter.repeat(40) });

beforeEach(() => {
  newDesktop();
  mockPushed.mockClear();
  alerts.clear();
  for (const method of [READ, PUSH]) desktop.methods.add(method);
  found = { ok: true, files: [text('a.ts', [3, 9])], more: 0, commits: commits('b') };
  desktop.answers[READ] = () => found;
  desktop.answers[PUSH] = () => ({ ok: true, branch: 'fix', commit: 'd'.repeat(40) });
});
afterEach(async () => {
  await unmountAll();
  // Another computer: the choices made for this test are forgotten.
  for (const listener of jest.requireMock<{ changes: Set<() => void> }>('@/store/connection').changes) listener();
});

type Shown = Awaited<ReturnType<typeof show>>;
const open = (hand = '1', more: Record<string, string> = {}): Promise<Shown> => {
  mockParams = { projectId: 'p', folder: '/code/widgets', forge: 'github', remote: 'origin', number: '7', base: 'main', branch: 'fix', hand, ...more };
  return show(<ConflictsScreen />);
};
async function tap(screen: Shown, ...labels: string[]): Promise<void> {
  for (const label of labels) {
    if (!(await pressText(screen, label)) && !(await pressLabel(screen, label))) throw new Error(`There is no "${label}" to tap: ${textsOf(screen).join(' | ')}`);
    await settle();
  }
}
/** Chooses in the conflict at a place of the file, by the words of the choice. */
async function pick(screen: Shown, at: number, label: string): Promise<void> {
  const radios = screen.container.queryAll((node) => node.props.accessibilityRole === 'radio' && node.queryAll((inner) => inner.type === 'Text')[0]?.children.join('') === label);
  type Fiber = { memoizedProps?: { onPress?: () => void }; return: Fiber | null };
  let fiber = radios[at]?.unstable_fiber as Fiber | null | undefined;
  while (fiber && typeof fiber.memoizedProps?.onPress !== 'function') fiber = fiber.return;
  await act(async () => {
    fiber?.memoizedProps?.onPress?.();
  });
}
const chosen = (screen: Shown) => screen.container.queryAll((node) => node.props.accessibilityRole === 'radio' && (node.props.accessibilityState as { checked: boolean }).checked).map((node) => node.queryAll((inner) => inner.type === 'Text')[0]?.children.join(''));
const sent = () => asked(PUSH).map((params) => params[2] as { files: unknown });

describe('the conflicts, only shown', () => {
  it('are the lines of the two branches, with no choice to make', async () => {
    found.files = [text('a.ts', [3], { messages: ['CONFLICT (content)'], cut: true, blocks: [block(3, { base: ['old 3', ''] })] })];
    found.more = 2;
    const screen = await open('');
    expect(asked(READ)).toEqual([['p', '/code/widgets', ASK]]);
    expect(textsOf(screen)).toEqual(expect.arrayContaining(['a.ts', 'CONFLICT (content)', 'Line 3', 'main', 'main 3', 'Common ancestor', 'old 3', 'This branch', 'fix 3', 'Not every conflict of this file is shown.', 'Conflicting files not shown: 2.']));
    expect(chosen(screen)).toEqual([]);
    expect(textsOf(screen)).not.toContain('Commit and push…');
  });

  it('go from a file to the next and round again', async () => {
    found.files = [text('a.ts', [3]), file('logo.png', { note: 'binary' })];
    const screen = await open('');
    expect(textsOf(screen)).toEqual(expect.arrayContaining(['a.ts', '1 of 2']));
    await tap(screen, 'Next file');
    expect(textsOf(screen)).toEqual(expect.arrayContaining(['logo.png', '2 of 2', 'A binary file: there are no lines to show.']));
    await tap(screen, 'Next file');
    expect(textsOf(screen)).toContain('a.ts');
    await tap(screen, 'Previous file');
    expect(textsOf(screen)).toContain('logo.png');
  });

  it('say when there is none, or why they could not be read, and are read again', async () => {
    found.files = [];
    const screen = await open();
    expect(textsOf(screen)).toContain('Git merges this branch into main with no conflict.');
    desktop.answers[READ] = () => ({ error: 'Git 2.38 or newer is needed.' });
    await tap(screen, 'Read again');
    expect(textsOf(screen)).toContain('Git 2.38 or newer is needed.');
    desktop.answers[READ] = () => ({ error: '' });
    await tap(screen, 'Read again');
    expect(textsOf(screen)).toContain('The conflicts could not be read.');
  });
});

describe('the conflicts, resolved by hand', () => {
  it('are committed and pushed once each has a choice, and only after a yes', async () => {
    const screen = await open();
    expect(textsOf(screen)).toContain('Choose for every conflict first. One file has something left to choose.');
    expect(await pressText(screen, 'Commit and push…')).toBe(false);
    await pick(screen, 0, 'This branch');
    await pick(screen, 1, 'main');
    expect(chosen(screen)).toEqual(['This branch', 'main']);
    await tap(screen, 'Commit and push…');
    expect(alerts.text).toBe('Merge main into fix with these choices and push the commit to fix. Commit hooks do not run.');
    await alerts.answer('Cancel');
    expect(sent()).toEqual([]);
    const reads = jest.spyOn(queryClient, 'invalidateQueries');
    await alerts.answer('Commit and push');
    await settle();
    expect(sent()).toEqual([{ ...ASK, commits: found.commits, files: [{ path: 'a.ts', blocks: ['theirs', 'ours'] }] }]);
    expect(textsOf(screen)).toContain(`Pushed ddddddd to fix. Refresh to see the new state of the request.`);
    // The pages of the request are read again, and nothing else is.
    const predicate = reads.mock.calls[0]?.[0]?.predicate as unknown as (query: { queryKey: unknown[] }) => boolean;
    const isRead = (name: unknown) => predicate({ queryKey: [name] });
    expect(['pull-requests', 'pull-request-conversation', 'gitlab', 'pull-conflicts', 3].map(isRead)).toEqual([true, true, true, false, false]);
    reads.mockRestore();
  });

  it('take a typed text, which starts from both sides', async () => {
    found.files = [text('a.ts', [3])];
    const screen = await open();
    await pick(screen, 0, 'Edit');
    const field = () => screen.container.queryAll((node) => node.type === 'TextInput')[0]!;
    expect(field().props.value).toBe('main 3\nfix 3');
    await act(async () => {
      (field().props.onChangeText as (text: string) => void)('mine');
    });
    // Tapped again, it keeps what was typed.
    await pick(screen, 0, 'Edit');
    expect(field().props.value).toBe('mine');
    await tap(screen, 'Commit and push…');
    await alerts.answer('Commit and push');
    await settle();
    expect(sent()[0]?.files).toEqual([{ path: 'a.ts', blocks: [{ text: 'mine' }] }]);
  });

  it('take no text where a field would change the file, and a side for a file with no lines', async () => {
    found.files = [text('latin.txt', [3], { editable: false }), file('logo.png', { note: 'binary', resolve: 'sides' }), file('gone.ts', { resolve: 'sides', gone: 'theirs' })];
    const screen = await open();
    const edit = screen.container.queryAll((node) => node.props.accessibilityRole === 'radio').at(-1);
    expect((edit?.props.accessibilityState as { disabled: boolean }).disabled).toBe(true);
    await pick(screen, 0, 'Both');
    expect(textsOf(screen)).toContain('Choose for every conflict first. 2 files have something left to choose.');
    await tap(screen, 'Next file', 'The file as in main', 'Next file', 'Delete the file, as this branch does');
    await tap(screen, 'Commit and push…');
    await alerts.answer('Commit and push');
    await settle();
    expect(sent()[0]?.files).toEqual([
      { path: 'latin.txt', blocks: ['both'] },
      { path: 'logo.png', side: 'ours' },
      { path: 'gone.ts', side: 'theirs' },
    ]);
  });

  it('are left to an agent when one of them cannot be resolved here', async () => {
    found.files = [file('module', { note: 'no-text' })];
    const screen = await open();
    expect(textsOf(screen)).toEqual(expect.arrayContaining(['This conflict cannot be resolved here: use an agent.', 'Not every conflict can be resolved here: use an agent.']));
  });

  it('say why the push was refused, and start anew with other commits', async () => {
    found.files = [text('a.ts', [3])];
    desktop.answers[PUSH] = () => ({ error: 'The branches moved since the conflicts were read. Read them again.', code: 'moved' });
    const screen = await open();
    await pick(screen, 0, 'Both');
    await tap(screen, 'Commit and push…');
    await alerts.answer('Commit and push');
    await settle();
    expect(textsOf(screen)).toContain('The branches moved since the conflicts were read. Read them again.');
    // The choices are still there for another try.
    expect(chosen(screen)).toEqual(['Both']);
    found = { ...found, commits: commits('c') };
    await tap(screen, 'Read again');
    expect(chosen(screen)).toEqual([]);
    expect(textsOf(screen)).not.toContain('The branches moved since the conflicts were read. Read them again.');
  });

  it('keep the choices when the screen is left, and forget them when they are read again', async () => {
    const screen = await open();
    await pick(screen, 0, 'Both');
    await unmountAll();
    const back = await open();
    expect(chosen(back)).toEqual(['Both']);
    await tap(back, 'Read again');
    expect(chosen(back)).toEqual([]);
  });
});

describe('the screen', () => {
  it('needs a computer that knows conflicts, and one that resolves them for the choices', async () => {
    desktop.methods.delete(PUSH);
    expect(textsOf(await open())).not.toContain('Commit and push…');
    await unmountAll();
    desktop.methods.delete(READ);
    expect(textsOf(await open())).toEqual(['The conflicts need a newer Axiboard on the computer.']);
  });

  it('reads a merge request of GitLab from the remote the computer uses, when none was chosen', async () => {
    const screen = await open('1', { forge: 'gitlab', remote: '' });
    const ask = { ...ASK, forge: 'gitlab', remote: null };
    expect(asked(READ)[0]?.[2]).toEqual(ask);
    await pick(screen, 0, 'Both');
    await pick(screen, 1, 'Both');
    await tap(screen, 'Commit and push…');
    await alerts.answer('Commit and push');
    await settle();
    expect(sent()[0]).toMatchObject(ask);
  });

  it('says so when it is opened without a request', async () => {
    expect(textsOf(await open('1', { forge: 'bitbucket' }))).toEqual(['This screen was opened without a pull request.']);
    expect(asked(READ)).toEqual([]);
  });
});

describe('the buttons of a request with conflicts', () => {
  const start = jest.fn<(request: StartRequest) => void>();
  const buttons = (more: Partial<React.ComponentProps<typeof PullConflicts>> = {}) => show(<PullConflicts {...OF} project="acme/widgets" title="#7 Fix" start={start} {...more} />);
  beforeEach(() => {
    start.mockClear();
  });

  it('open the conflicts, to see or to resolve', async () => {
    const shown = await buttons();
    const params = { projectId: 'p', folder: '/code/widgets', forge: 'github', remote: 'origin', number: '7', base: 'main', branch: 'fix' };
    await tap(shown, 'Show conflicts');
    expect(mockPushed).toHaveBeenLastCalledWith({ pathname: '/pulls/conflicts', params: { ...params, hand: '' } });
    await tap(shown, 'Resolve by hand');
    expect(mockPushed).toHaveBeenLastCalledWith({ pathname: '/pulls/conflicts', params: { ...params, hand: '1' } });
    // Nothing is fetched before a button asks for it.
    expect(asked(READ)).toEqual([]);
  });

  it('start a session on them, told the files once they are known', async () => {
    const shown = await buttons();
    await tap(shown, 'Resolve with an agent');
    expect(start.mock.calls[0]?.[0]).toMatchObject({ title: '#7 Fix', planItem: { file: 'github-pulls', itemText: 'acme/widgets#7' } });
    expect(start.mock.calls[0]?.[0].prompt).toContain('Resolve the merge conflicts of GitHub pull request #7 of acme/widgets (fix into main).');
    expect(start.mock.calls[0]?.[0].prompt).not.toContain('Files in conflict:');
    await open();
    await tap(shown, 'Resolve with an agent');
    expect(start.mock.calls[1]?.[0].prompt).toContain('Files in conflict:\n- a.ts');
    await tap(await buttons({ forge: 'gitlab', remote: undefined, project: 'gitlab.example acme/widgets' }), 'Resolve with an agent');
    expect(start.mock.calls[2]?.[0]).toMatchObject({ planItem: { file: 'gitlab-mrs', itemText: 'acme/widgets!7' } });
  });

  it('are fewer with an older computer, or one that starts nothing', async () => {
    expect(textsOf(await buttons({ start: null }))).toEqual(['Show conflicts', 'Resolve by hand']);
    expect(textsOf(await buttons({ project: undefined }))).toEqual(['Show conflicts', 'Resolve by hand']);
    desktop.methods.delete(PUSH);
    expect(textsOf(await buttons())).toEqual(['Show conflicts']);
    desktop.methods.delete(READ);
    expect(textsOf(await buttons())).toEqual([]);
  });
});
