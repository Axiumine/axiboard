// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { act } from 'react';
import { QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { createRoot } from 'test-renderer';

import { pressText, textsOf } from '@/activity/testing/press';
import type { PullRequestFile } from '@/pulls/model';
import { queryClient } from '@/remote/query';
import { CommitFiles, PullRequestFiles } from '../PullRequestFiles';

const mockRequest = jest.fn<(method: string, params: unknown[]) => Promise<any>>();
let mockSupported = true;

jest.mock('@expo/vector-icons/Ionicons', () => ({ __esModule: true, default: () => null }));
jest.mock('@/components/git/DiffLines', () => {
  const { Text } = jest.requireActual<typeof import('react-native')>('react-native');
  return {
    DiffLines: ({ lines }: { lines: { text: string }[] }) => (
      <>
        {lines.map((line, i) => (
          <Text key={i}>{line.text}</Text>
        ))}
      </>
    ),
  };
});
jest.mock('@/store/connection', () => ({
  request: (method: string, params: unknown[]) => mockRequest(method, params),
  useCapability: () => mockSupported,
  // git/chosen-remotes.ts follows the connection for as long as the app runs.
  onDesktopEvent: () => () => {},
  useConnection: Object.assign((select: (state: unknown) => unknown) => select({ status: { state: 'online' } }), { getState: () => ({ status: { state: 'online' } }), subscribe: () => () => {} }),
  hasCapability: () => false,
}));

const file = (path: string, more: Partial<PullRequestFile> = {}): PullRequestFile => ({ path, oldPath: null, status: 'modified', insertions: 0, deletions: 0, patch: null, ...more });
let files: PullRequestFile[];
let diffs: Record<string, unknown>;
const asked = () => mockRequest.mock.calls.filter(([method]) => method === 'get-pull-request-file-diff').map(([, params]) => params);

beforeEach(() => {
  mockSupported = true;
  files = [file('prompt.txt')];
  diffs = { 'prompt.txt': { ok: true, patch: '@@ -1 +1 @@\n-old\n+new' } };
  mockRequest.mockReset();
  mockRequest.mockImplementation(async (method, params) => (method === 'get-pull-request-file-diff' ? diffs[(params[2] as { path: string }).path] : { ok: true, files }));
});

const mounted: ReturnType<typeof createRoot>[] = [];
afterEach(async () => {
  for (const renderer of mounted.splice(0))
    await act(async () => {
      renderer.unmount();
    });
  queryClient.clear();
});

const settle = () =>
  act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 20));
  });
async function show(element: React.ReactElement) {
  const renderer = createRoot();
  mounted.push(renderer);
  await act(async () => {
    renderer.render(<QueryClientProvider client={queryClient}>{element}</QueryClientProvider>);
  });
  await settle();
  return renderer;
}
async function openFile(renderer: ReturnType<typeof createRoot>, name: string) {
  await pressText(renderer, name);
  await settle();
  return textsOf(renderer);
}
const pull = <PullRequestFiles projectId="p" folder="/code/widgets" remote="origin" number={7} headOid="abc" />;

describe('a file GitHub gives no patch for', () => {
  it('shows the diff the computer makes of its text, asked for when it is opened', async () => {
    const renderer = await show(pull);
    expect(asked()).toEqual([]);
    expect(await openFile(renderer, 'prompt.txt')).toContain('+new');
    expect(asked()).toEqual([['p', '/code/widgets', { remote: 'origin', number: 7, path: 'prompt.txt', oldPath: null, status: 'modified' }]]);
  });

  it('asks by the commit in the Commits tab', async () => {
    const renderer = await show(<CommitFiles pullRef={{ projectId: 'p', folder: '/code/widgets', remote: undefined, number: 7 }} sha="def" />);
    expect(await openFile(renderer, 'prompt.txt')).toContain('+new');
    expect(asked()).toEqual([['p', '/code/widgets', { sha: 'def', path: 'prompt.txt', oldPath: null, status: 'modified' }]]);
  });

  it('asks again for another pull request with the same head commit', async () => {
    await openFile(await show(pull), 'prompt.txt');
    diffs = { 'prompt.txt': { ok: true, patch: '@@ -1 +1 @@\n+against the release branch' } };
    const other = <PullRequestFiles projectId="p" folder="/code/widgets" remote="origin" number={8} headOid="abc" />;
    expect(await openFile(await show(other), 'prompt.txt')).toContain('+against the release branch');
  });

  it('says what the computer found when there is no diff', async () => {
    files = [file('a.dat'), file('big.txt'), file('same.txt')];
    diffs = { 'a.dat': { ok: true, binary: true }, 'big.txt': { ok: true, tooLarge: true }, 'same.txt': { ok: true, patch: '' } };
    const renderer = await show(pull);
    await openFile(renderer, 'a.dat');
    await openFile(renderer, 'big.txt');
    expect(await openFile(renderer, 'same.txt')).toEqual(expect.arrayContaining(['A binary file.', 'This file is too large to show its diff here.', 'Its text did not change.']));
  });

  it('says why it could not be read, and tries again', async () => {
    diffs = { 'prompt.txt': { error: 'gh is not logged in' } };
    const renderer = await show(pull);
    expect(await openFile(renderer, 'prompt.txt')).toContain('gh is not logged in');
    diffs = { 'prompt.txt': { ok: true, patch: '@@ -1 +1 @@\n+again' } };
    await pressText(renderer, 'Try again');
    await settle();
    expect(textsOf(renderer)).toContain('+again');
  });

  it('shows as before with a computer that cannot make the diff', async () => {
    mockSupported = false;
    const renderer = await show(pull);
    expect(await openFile(renderer, 'prompt.txt')).toContain('A binary file, or a diff GitHub does not show.');
    expect(asked()).toEqual([]);
  });

  it('asks nothing when GitHub already said why there is no patch', async () => {
    files = [file('huge.txt', { tooLarge: true }), file('moved.txt', { status: 'renamed', oldPath: 'was.txt' })];
    const renderer = await show(pull);
    await openFile(renderer, 'huge.txt');
    expect(await openFile(renderer, 'moved.txt')).toEqual(expect.arrayContaining(["This pull request's diffs are too large to show them all here.", 'Renamed, nothing else changed.']));
    expect(asked()).toEqual([]);
  });

  it('reads three at a time when all are opened at once', async () => {
    files = ['a', 'b', 'c', 'd'].map((name) => file(name));
    const waiting: (() => void)[] = [];
    mockRequest.mockImplementation((method) => (method === 'get-pull-request-file-diff' ? new Promise((resolve) => waiting.push(() => resolve({ ok: true, patch: '' }))) : Promise.resolve({ ok: true, files })));
    const renderer = await show(pull);
    const expand = renderer.container.queryAll((node) => node.props.accessibilityLabel === 'Expand all')[0]!;
    await act(async () => {
      (expand.props.onClick as (event: unknown) => void)({});
    });
    await settle();
    expect(asked()).toHaveLength(3);
    await act(async () => {
      waiting.shift()!();
    });
    await settle();
    expect(asked()).toHaveLength(4);
    await act(async () => {
      for (const done of waiting.splice(0)) done();
    });
  });
});
