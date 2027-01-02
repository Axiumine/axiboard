// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The menus of the Git tab on a phone, whole: a row of the history with the settings of its repository, and a worktree.

import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';

import { textsOf } from '@/activity/testing/press';
import { desktop, newDesktop, settle, show, unmountAll } from '@/agents/testing/desktop';
import { alerts, press, shows, tap } from '@/agents/testing/knowledge-actions';
import { WorktreesTab } from '@/components/project/tabs/WorktreesTab';
import { useProjectUiStore } from '@/projects/ui-store';
import { GitGraphView } from '../GitGraphView';

const mockDismissTo = jest.fn();
jest.mock('expo-router', () => ({ router: { push: () => {}, dismissTo: (to: unknown) => mockDismissTo(to) }, Stack: { Screen: () => null }, useFocusEffect: () => {}, useIsFocused: () => true }));
jest.mock('expo-clipboard', () => ({ setStringAsync: async () => true }));
jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 0, right: 0, bottom: 0, left: 0 }) }));
jest.mock('@expo/vector-icons/Ionicons', () => ({ __esModule: true, default: () => null }));
jest.mock('@/notifications/front', () => ({ onFront: () => () => {} }));
jest.mock('@/store/connection', () => ({ ...jest.requireActual<typeof import('@/agents/testing/desktop')>('@/agents/testing/desktop').connection, onDesktopEvent: () => () => {} }));
jest.mock('@/components/Sheet', () => jest.requireActual<typeof import('@/agents/testing/knowledge-actions')>('@/agents/testing/knowledge-actions').sheet);
jest.mock('@/components/PullRefresh', () => ({ usePullRefresh: () => undefined }));
jest.mock('@/components/TextPrompt', () => ({ TextPrompt: () => null }));
jest.mock('@/components/git/CommitDetails', () => ({ CommitDetails: () => null }));
jest.mock('@/components/git/UncommittedPanel', () => ({ UncommittedPanel: () => null }));
jest.mock('@/components/git/GraphTools', () => ({ FindBar: () => null, GraphTools: () => null, PhoneGitBar: () => null }));
jest.mock('@/components/git/useReadOnReturn', () => ({ useReadOnReturn: () => {}, useOnFront: () => {} }));
jest.mock('@/components/worktrees/SelectionBar', () => ({ SelectionBar: () => null }));
jest.mock('@/components/project/useTabScroll', () => ({ useTabScroll: () => ({}) }));
jest.mock('@/projects/open-session', () => ({ useOpenSession: () => () => {} }));
jest.mock('@/components/git/CommitRow', () => {
  const { Text } = jest.requireActual<typeof import('react-native')>('react-native');
  const CommitRow = ({ row, onLongPress, pictures }: { row: { subject: string }; onLongPress: () => void; pictures?: object }) => <Text onPress={onLongPress}>{`${row.subject}${pictures ? ' (pictured)' : ''}`}</Text>;
  return { CommitRow, TableHeader: () => null, CHECK_WIDTH: 24, PICTURE_WIDTH: 19, ROW_LEFT: 8, ROW_RIGHT: 8, TEXT_GAP: 8 };
});

const FOLDER = '/work/shop';
const at = '2026-12-01T10:00:00Z';
const commit = (hash: string, subject: string, extra = {}) => ({ hash, shortHash: hash.slice(0, 7), parents: [], authorName: 'Ann', authorEmail: 'ann@example.com', authorDate: at, commitDate: at, subject, ...extra });

beforeEach(() => {
  newDesktop();
  mockDismissTo.mockClear();
  for (const method of ['get-git-graph-repo-config', 'create-git-graph-archive', 'prepare-git-graph-archive', 'knowledge-query', 'read-git-graph-avatar', 'get-project-worktrees']) desktop.methods.add(method);
  Object.assign(desktop.answers, {
    'get-project-git-graph': () => ({
      ok: true,
      hasMore: false,
      commits: [commit('a'.repeat(40), 'Top', { isHead: true, refs: { heads: ['main'], remotes: [], tags: [] } }), commit('b'.repeat(40), 'Below', { refs: { heads: ['fix/12'], remotes: [], tags: [] } })],
      stashes: [],
      uncommitted: { changeCount: 1 },
      refs: { heads: [{ name: 'main', hash: 'a'.repeat(40), isHead: true, upstream: null }], remotes: [{ remote: 'origin', name: 'fix/12' }], tags: [{ name: 'v1' }] },
    }),
    'get-git-graph-repo-config': () => ({ ok: true, config: { trustedExternalConfig: true, fetchAvatars: true, issueLinking: { regex: '(\\d+)', url: 'https://issues.example/$1' } } }),
    'get-git-graph-global-preferences': () => ({ ok: true, preferences: { dialogDefaults: { merge: { squashCommits: true } } } }),
    'get-git-graph-remotes': () => ({ ok: true, remotes: [{ name: 'origin', url: 'git@github.com:acme/shop.git' }] }),
    'get-harnesses': () => [],
  });
});
afterEach(async () => {
  await unmountAll();
  jest.restoreAllMocks();
});

describe('a row of the history', () => {
  const graph = (projectId = 'p') => show(<GitGraphView projectId={projectId} folders={[FOLDER]} embedded />);

  it('has the actions against the branch checked out, its pages and its impact', async () => {
    const screen = await graph();
    await tap(screen, 'Below (pictured)');
    for (const label of ['Merge this commit into main…', 'Merge fix/12 into main…', 'View Issue of fix/12', 'Create archive of fix/12…', 'Impact of the changes since this Commit']) expect(shows(screen, label)).toBe(true);
    await tap(screen, 'Impact of the changes since this Commit');
    expect(useProjectUiStore.getState().get('p').knowledgeImpact).toEqual({ against: 'since', ref: 'b'.repeat(40) });
    await tap(screen, 'Top (pictured)');
    expect(shows(screen, 'Merge this commit into main…')).toBe(false);
    await tap(screen, 'Close sheet');
    await tap(screen, 'Uncommitted Changes (1) (pictured)');
    await tap(screen, 'Impact of the uncommitted changes');
    expect(useProjectUiStore.getState().get('p').knowledgeImpact).toEqual({ against: 'uncommitted', ref: '' });
    // The dialogs start from the computer's defaults.
    await tap(screen, 'Below (pictured)');
    await tap(screen, 'Merge this commit into main…');
    expect(shows(screen, 'Squash Message Format')).toBe(true);
  });

  it('of Mercurial has neither', async () => {
    const screen = await graph('hg:p');
    await tap(screen, 'Below (pictured)');
    expect(textsOf(screen).filter((text) => /Impact|Issue|archive/.test(text))).toEqual([]);
    expect(shows(screen, 'Graft…')).toBe(true);
  });
});

describe('a worktree', () => {
  const tree = (path: string, extra = {}) => ({
    path,
    head: 'abc',
    branch: path.split('/').pop(),
    detached: false,
    bare: false,
    locked: false,
    lockReason: '',
    prunable: false,
    prunableReason: '',
    isMain: false,
    exists: true,
    kind: 'classic',
    attached: false,
    attachedMode: null,
    attachedPath: null,
    dirty: false,
    ahead: 0,
    behind: 0,
    ...extra,
  });
  const project = { id: 'p', name: 'Shop', root: FOLDER, folders: [{ path: FOLDER }, { path: '/work/fix' }] } as never;

  it('shows what its branch changes, once its folder is in the project', async () => {
    const questions = alerts();
    desktop.answers['get-project-worktrees'] = () => ({ ok: true, homeDir: '/home', settings: {}, repositories: [{ id: 'r', name: 'shop', mainPath: FOLDER, worktrees: [tree(FOLDER, { isMain: true }), tree('/work/fix', { attached: true, attachedPath: '/work/fix' }), tree('/work/loose')] }] });
    const screen = await show(<WorktreesTab project={project} />);
    const menu = async (name: string) => {
      const [row] = screen.container.queryAll((node) => typeof node.props.accessibilityLabel === 'string' && node.props.accessibilityLabel.split(',')[0] === name && node.props.accessibilityRole !== 'text');
      if (!row) throw new Error(`No row ${name}: ${textsOf(screen).join(' | ')}`);
      expect(await press(screen, row.props.accessibilityLabel as string)).toBe(true);
    };
    await menu('fix');
    await tap(screen, 'Impact in Node Knowledge');
    expect(mockDismissTo).toHaveBeenCalledWith({ pathname: '/project/[id]', params: { id: 'p', tab: 'knowledge' } });
    expect(useProjectUiStore.getState().get('p')).toMatchObject({ knowledgeFolder: '/work/fix', knowledgeImpact: { against: 'branch', ref: '' } });
    await menu('loose');
    await tap(screen, 'Impact in Node Knowledge');
    expect(questions.last()).toMatchObject({ title: 'Attach it first' });

    await settle();
  });
});
