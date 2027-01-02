// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The files of a commit and of a comparison on a phone: the menu of each, the file at a revision, and its author's picture.
import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';

import { textsOf } from '@/activity/testing/press';
import { asked, desktop, newDesktop, settle, show, unmountAll } from '@/agents/testing/desktop';
import { press, shows, tap } from '@/agents/testing/knowledge-actions';
import CompareScreen from '@/app/compare';
import FileAtRevisionScreen from '@/app/file-at-revision';
import { AuthorPicture } from '../AuthorPicture';
import { CommitDetails } from '../CommitDetails';

const mockPush = jest.fn();
const mockCopy = jest.fn(async (_text: string): Promise<boolean> => true);
let mockParams: Record<string, string> = {};
let mockWidth = 400;
jest.mock('expo-clipboard', () => ({ setStringAsync: (text: string) => mockCopy(text) }));
jest.mock('expo-router', () => ({
  router: { push: (to: unknown) => mockPush(to) },
  Stack: { Screen: () => null },
  useLocalSearchParams: () => mockParams,
  useNavigation: () => ({ dispatch: () => {} }),
}));
jest.mock('expo-router/react-navigation', () => ({ CommonActions: { setParams: () => ({}) }, useNavigationState: () => null, useRoute: () => ({ key: 'r' }) }));
jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 0, right: 0, bottom: 0, left: 0 }) }));
jest.mock('@expo/vector-icons/Ionicons', () => ({ __esModule: true, default: () => null }));
jest.mock('@/layout/size', () => ({ useAreaWidth: () => mockWidth, useWindowHeight: () => 800 }));
jest.mock('@/store/connection', () => ({ ...jest.requireActual<typeof import('@/agents/testing/desktop')>('@/agents/testing/desktop').connection, onDesktopEvent: () => () => {} }));
jest.mock('@/components/Sheet', () => jest.requireActual<typeof import('@/agents/testing/knowledge-actions')>('@/agents/testing/knowledge-actions').sheet);
jest.mock('@/components/git/DetailsFrame', () => ({ DetailsFrame: ({ children }: { children: React.ReactNode }) => children }));
jest.mock('@/components/git/StepDiffPager', () => ({ StepDiffPager: () => null }));
jest.mock('@/components/files/CodeEditor', () => {
  const { Text } = jest.requireActual<typeof import('react-native')>('react-native');
  return { CodeEditor: ({ text, editable }: { text: string; editable: boolean }) => <Text>{`${editable ? 'edits' : 'reads'} ${text}`}</Text> };
});

const COMMIT = { hash: 'c'.repeat(40), shortHash: 'ccccccc', parents: ['b'.repeat(40)], authorName: 'Ann', authorEmail: 'Ann@Example.com', authorDate: '2026-12-01T10:00:00Z', committerName: 'Ann', commitDate: '2026-12-01T10:00:00Z', subject: 'Fix the cart', body: '' };
const FILES = [
  { path: 'src/cart.ts', oldPath: null, status: 'modified', insertions: 1, deletions: 0 },
  { path: 'old.ts', oldPath: null, status: 'deleted', insertions: 0, deletions: 4 },
];
const reset = jest.fn();
const WHERE = { projectId: 'p', folder: '/work/shop' };

beforeEach(() => {
  newDesktop();
  mockPush.mockClear();
  mockCopy.mockClear();
  reset.mockClear();
  mockWidth = 400;
  desktop.answers['get-git-graph-commit-detail'] = () => ({ ok: true, commit: COMMIT, files: FILES });
  desktop.answers['get-git-graph-compare-detail'] = ([, , from]) => ({ ok: true, files: from === 'a1' ? FILES : [] });
  desktop.answers['get-git-graph-global-preferences'] = () => ({});
  desktop.answers['read-git-graph-avatar'] = () => ({ ok: true, picture: 'data:image/png;base64,AA' });
});
afterEach(unmountAll);

type Screen = Awaited<ReturnType<typeof show>>;

/** Holds the finger on a text. */
async function hold(screen: Screen, text: string) {
  type Fiber = { memoizedProps?: { onLongPress?: () => void }; return: Fiber | null };
  const [node] = screen.container.queryAll((one) => one.type === 'Text' && one.children.join('') === text);
  let at = (node?.unstable_fiber as Fiber | undefined) ?? null;
  while (at && !at.memoizedProps?.onLongPress) at = at.return;
  if (!at) throw new Error(`Nothing to hold at "${text}". On screen: ${textsOf(screen).join(' | ')}`);
  const { onLongPress } = at.memoizedProps!;
  await act(async () => {
    onLongPress!();
  });
  await settle();
}

const details = (pictures = false) => (
  <CommitDetails
    {...WHERE}
    row={{ ...COMMIT, kind: 'commit' }}
    below={[]}
    place={{ left: 0, width: 400, stick: 0 }}
    shift={0 as never}
    colour={() => 'red'}
    fileView="list"
    onFileView={() => {}}
    compact
    lastViewed={null}
    onViewed={() => {}}
    isLoaded={() => false}
    onOpenCommit={() => {}}
    onReset={reset}
    pictures={pictures ? WHERE : undefined}
    onClose={() => {}}
  />
);
const options = (screen: Screen) => {
  const texts = textsOf(screen);
  return texts.slice(texts.findIndex((text) => text.startsWith('sheet: ')) + 1);
};

describe('a file of a commit', () => {
  it('has the menu of the computer, and opens as each entry says', async () => {
    const screen = await show(details());
    await hold(screen, 'src/cart.ts');
    expect(options(screen)).toEqual(['View Diff', 'View File at this Revision', 'View Diff with Working File', 'Open File', 'Reset File to this Revision…', 'Copy Absolute File Path', 'Copy Relative File Path']);
    const from = COMMIT.parents[0];
    const path = 'src/cart.ts';
    const opens: [string, object][] = [
      ['View Diff', { pathname: '/diff', params: { ...WHERE, path, from, to: COMMIT.hash } }],
      ['View File at this Revision', { pathname: '/file-at-revision', params: { ...WHERE, path, revision: COMMIT.hash, detail: 'ccccccc · Fix the cart' } }],
      ['View Diff with Working File', { pathname: '/diff', params: { ...WHERE, path, from } }],
      ['Open File', { pathname: '/file', params: { root: '/work/shop', path } }],
    ];
    for (const [label, to] of opens) {
      if (!shows(screen, label)) await hold(screen, path);
      await tap(screen, label);
      expect(mockPush).toHaveBeenLastCalledWith(to);
    }
    await hold(screen, path);
    await tap(screen, 'Reset File to this Revision…');
    expect(reset).toHaveBeenCalledWith(path);
    mockCopy.mockRejectedValueOnce(new Error('no clipboard'));
    for (const label of ['Copy Absolute File Path', 'Copy Relative File Path']) {
      await hold(screen, path);
      await tap(screen, label);
    }
    expect(mockCopy.mock.calls).toEqual([['/work/shop/src/cart.ts'], [path]]);
    await hold(screen, path);
    await tap(screen, 'Close sheet');
    expect(shows(screen, 'View Diff')).toBe(false);
  });

  it('that the commit deleted is not there to open', async () => {
    const screen = await show(details());
    await hold(screen, 'old.ts');
    expect(options(screen)).toEqual(['View Diff', 'View Diff with Working File', 'Reset File to this Revision…', 'Copy Absolute File Path', 'Copy Relative File Path']);
  });
});

describe('a Code Review', () => {
  let config: { codeReview?: Record<string, { reviewedPaths: string[] }> };
  const bold = (screen: Screen) =>
    screen.container
      .queryAll((node) => node.type === 'Text' && JSON.stringify(node.props.style ?? null).includes('"fontWeight":"700"'))
      .map((node) => node.children.join(''))
      .filter((text) => text.endsWith('.ts'));

  beforeEach(() => {
    for (const method of ['get-git-graph-repo-config', 'set-git-graph-repo-config']) desktop.methods.add(method);
    config = {};
    desktop.answers['get-git-graph-repo-config'] = () => ({ ok: true, config });
    desktop.answers['set-git-graph-repo-config'] = ([, , patch]) => {
      config = { ...config, ...patch };
      return { ok: true };
    };
  });

  it('of a commit tells the files not read yet, and counts one that is opened', async () => {
    const screen = await show(details());
    await hold(screen, 'src/cart.ts');
    expect(options(screen)).not.toContain('Mark as Reviewed');
    await tap(screen, 'Close sheet');
    await tap(screen, 'Start Code Review');
    expect([shows(screen, 'End Code Review (0/2)'), bold(screen)]).toEqual([true, ['src/cart.ts', 'old.ts']]);
    await hold(screen, 'src/cart.ts');
    await tap(screen, 'View File at this Revision');
    expect([shows(screen, 'End Code Review (1/2)'), bold(screen)]).toEqual([true, ['old.ts']]);
    await hold(screen, 'src/cart.ts');
    await tap(screen, 'Mark as Not Reviewed');
    await hold(screen, 'old.ts');
    await tap(screen, 'Mark as Reviewed');
    expect(config.codeReview![COMMIT.hash]!.reviewedPaths).toEqual(['old.ts']);
    await tap(screen, 'src/cart.ts');
    expect(config.codeReview![COMMIT.hash]!.reviewedPaths).toEqual(['old.ts', 'src/cart.ts']);
    await tap(screen, 'End Code Review (2/2)');
    expect([config.codeReview, bold(screen)]).toEqual([{}, []]);
  });

  it('of a comparison is of its two commits, and of more there is none', async () => {
    mockParams = { ...WHERE, hashes: 'a1,b2', labels: 'a1,b2' };
    const screen = await show(<CompareScreen />);
    await tap(screen, 'Start Code Review');
    expect(bold(screen)).toEqual(['cart.ts', 'old.ts']);
    await tap(screen, 'cart.ts');
    expect(config.codeReview!['a1..b2']!.reviewedPaths).toEqual(['src/cart.ts']);
    expect(bold(screen)).toEqual(['old.ts']);
    mockParams = { ...WHERE, hashes: 'a1,b2,c3', labels: 'a1,b2,c3' };
    expect(shows(await show(<CompareScreen />), 'Start Code Review')).toBe(false);
  });
});

describe('a file of a comparison', () => {
  const columns = { ...WHERE, hashes: 'a1,b2,#uncommitted', labels: 'a1,b2,now', subjects: '["One","Two","Three"]' };

  it.each([400, 900])('has the same menu, with nothing to reset (width %i)', async (width) => {
    mockWidth = width;
    mockParams = columns;
    const screen = await show(<CompareScreen />);
    await hold(screen, 'cart.ts');
    expect(options(screen)).toEqual(['View Diff', 'View File at this Revision', 'View Diff with Working File', 'Open File', 'Copy Absolute File Path', 'Copy Relative File Path']);
    await tap(screen, 'View File at this Revision');
    expect(mockPush).toHaveBeenLastCalledWith({ pathname: '/file-at-revision', params: { ...WHERE, path: 'src/cart.ts', revision: 'b2', detail: expect.stringContaining('b2') } });
    mockPush.mockClear();
    await hold(screen, 'cart.ts');
    await tap(screen, 'View Diff');
    expect(mockPush).toHaveBeenCalledTimes(width === 400 ? 1 : 0);
  });

  it('against the working tree has no revision to read', async () => {
    mockParams = { ...columns, hashes: 'a1,#uncommitted', labels: 'a1,now' };
    const screen = await show(<CompareScreen />);
    await hold(screen, 'cart.ts');
    expect(options(screen)).toEqual(['View Diff', 'Open File', 'Copy Absolute File Path', 'Copy Relative File Path']);
    await tap(screen, 'Close sheet');
    expect(shows(screen, 'View Diff')).toBe(false);
  });
});

describe('the file at a revision', () => {
  it('is there to read, or the computer says why it is not', async () => {
    mockParams = { ...WHERE, path: 'src/cart.ts', revision: 'c1', detail: 'c1 · Fix' };
    desktop.answers['get-git-graph-file-at-revision'] = () => ({ ok: true, content: 'the cart' });
    const screen = await show(<FileAtRevisionScreen />);
    expect(textsOf(screen)).toEqual(['c1 · Fix', 'reads the cart']);
    expect(asked('get-git-graph-file-at-revision')).toEqual([['p', '/work/shop', 'c1', 'src/cart.ts']]);
    mockParams = { ...WHERE, path: 'src/big.bin', revision: 'c1' };
    desktop.answers['get-git-graph-file-at-revision'] = () => ({ error: 'Binary file' });
    expect(textsOf(await show(<FileAtRevisionScreen />))).toEqual(['c1', 'Binary file']);
    mockParams = { ...WHERE, path: 'empty', revision: 'c1' };
    desktop.answers['get-git-graph-file-at-revision'] = () => ({ ok: true });
    expect(textsOf(await show(<FileAtRevisionScreen />))).toEqual(['c1', 'reads ']);
    mockParams = { ...WHERE, path: 'gone', revision: 'c1' };
    delete desktop.answers['get-git-graph-file-at-revision'];
    expect(textsOf(await show(<FileAtRevisionScreen />))[1]).toMatch(/no answer/);
    mockParams = {};
    expect(textsOf(await show(<FileAtRevisionScreen />))).toEqual(['']);
  });
});

describe("an author's picture", () => {
  const sources = (screen: Screen) => screen.container.queryAll((node) => node.type === 'Image').map((node) => (node.props.source as { uri: string }).uri);

  it('comes from the computer, once for an address, and is a letter without one', async () => {
    const screen = await show(details(true));
    expect(sources(screen)).toEqual(['data:image/png;base64,AA']);
    expect(asked('read-git-graph-avatar')).toEqual([['p', '/work/shop', 'ann@example.com']]);
    desktop.answers['read-git-graph-avatar'] = () => ({ ok: true, picture: null });
    expect(textsOf(await show(<AuthorPicture {...WHERE} email="bo@example.com" name="Bo" />))).toEqual(['B']);
    expect(textsOf(await show(<AuthorPicture {...WHERE} email="cy@example.com" name="" />))).toEqual(['C']);
    expect(asked('read-git-graph-avatar')).toHaveLength(3);
    await show(<AuthorPicture {...WHERE} email={'x'.repeat(321)} name="X" />);
    await show(<AuthorPicture {...WHERE} email=" " name="Y" />);
    expect(asked('read-git-graph-avatar')).toHaveLength(3);
  });

  it('is not asked where the pictures are off', async () => {
    const screen = await show(details());
    expect(sources(screen)).toEqual([]);
    expect(asked('read-git-graph-avatar')).toEqual([]);
    expect(await press(screen, 'nothing')).toBe(false);
  });
});
