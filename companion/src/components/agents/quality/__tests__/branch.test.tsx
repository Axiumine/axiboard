// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';

import { asked, desktop, newDesktop, settle, show, unmountAll } from '@/agents/testing/desktop';
import { choose, goOffline, goOnline, later, press, tap, tapTwice, watchAlerts, words } from '@/agents/testing/quality-away';
import { getDraft, setDraftText } from '@/sessions/drafts';
import { BRANCH_PARTIAL, RED_PROOF_OUTCOMES, findingsText } from '@axiboard/shared/agents-quality-checks';
import { BranchScreen } from '../BranchScreen';
import { QualityBar } from '../QualityBar';

const mockPush = jest.fn();
const mockCopy = jest.fn(async (_text: string) => true);
jest.mock('@/store/connection', () => jest.requireActual<typeof import('@/agents/testing/quality-away')>('@/agents/testing/quality-away').connection);
jest.mock('expo-router', () => ({ router: { push: (to: unknown) => mockPush(to) }, Stack: { Screen: () => null } }));
jest.mock('expo-clipboard', () => ({ setStringAsync: (text: string) => mockCopy(text) }));
jest.mock('@expo/vector-icons/Ionicons', () => ({ __esModule: true, default: () => null }));
jest.mock('react-native-keyboard-controller', () => jest.requireActual('react-native-keyboard-controller/jest'));
jest.mock('@/layout/bottomInset', () => ({ useWindowInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }));

const report = (over: object = {}) => ({
  base: { ref: 'main', commit: 'abc123' },
  risks: [{ text: 'Touches the database', files: Array.from({ length: 10 }, (_, i) => `db/${i}.sql`) }],
  weakened: [{ file: 'cart.test.ts', kind: 'skips', what: 'skipped 1 test' }],
  removedTests: [],
  testFiles: ['cart.test.ts'],
  isPartial: false,
  repository: '/demo/shop',
  repositories: ['/demo/shop'],
  ...over,
});
const PROVE = 'Check that the test failed before';
const RUN = 'Run this command';

beforeEach(() => {
  newDesktop();
  mockPush.mockClear();
  mockCopy.mockReset().mockResolvedValue(true);
  watchAlerts();
  setDraftText('s1', '');
  ['get-branch-report', 'draft-branch-findings', 'prepare-red-proof', 'run-red-proof', 'cancel-red-proof', 'get-agent-reviews', 'get-agent-duel'].forEach((method) => desktop.methods.add(method));
  Object.assign(desktop.answers, {
    'get-branch-report': () => report(),
    'draft-branch-findings': () => ({ text: 'Restore the test.' }),
    'prepare-red-proof': () => ({ commands: ['npm test', 'npm run unit'], tests: ['cart.test.ts'], base: 'main' }),
    'run-red-proof': () => ({ outcome: 'failed-before', reason: 'It failed on main', output: '1 failing' }),
    'cancel-red-proof': () => true,
    'get-projects': () => [{ sessions: [{ sessionId: 's1', runtime: 'claude' }] }],
  });
});
afterEach(async () => {
  await unmountAll();
  jest.restoreAllMocks();
});

const open = () => show(<BranchScreen sessionId="s1" />);

describe('what a branch changed', () => {
  it('names the risks, counting the files past eight, and says when it read only part', async () => {
    desktop.answers['get-branch-report'] = () => report({ isPartial: true });
    const screen = await open();
    expect(words(screen)).toContain('db/7.sql');
    expect(words(screen)).not.toContain('db/8.sql');
    expect(words(screen)).toContain('and 2 more');
    expect(words(screen)).toContain(BRANCH_PARTIAL);
    expect(asked('get-branch-report')[0]).toEqual(['s1']);
  });

  it('puts the findings in the prompt after what is there, asking for a copy and never a send', async () => {
    setDraftText('s1', 'First');
    const screen = await open();
    await press(screen, 'Put in the prompt');
    expect(asked('draft-branch-findings')).toEqual([['s1', 'copy', '/demo/shop']]);
    expect(getDraft('s1').text).toBe('First\nRestore the test.');
    expect(words(screen)).toContain('It is in the prompt, not sent.');
  });

  it('copies them, or says it could not; a refused draft leaves the prompt alone', async () => {
    desktop.answers['draft-branch-findings'] = () => ({ error: 'No' });
    const screen = await open();
    await press(screen, 'Put in the prompt');
    expect(getDraft('s1').text).toBe('');
    await press(screen, 'Copy');
    expect(mockCopy).toHaveBeenCalledWith(findingsText(report() as never));
    expect(words(screen)).toContain('Copied.');
    mockCopy.mockRejectedValue(new Error('no'));
    await press(screen, 'Copy');
    expect(words(screen)).toContain('Could not copy.');
  });

  it('offers no prompt for OpenCode', async () => {
    desktop.answers['get-projects'] = () => [{ sessions: [{ sessionId: 's1', runtime: 'opencode' }] }];
    expect(await tap(await open(), 'Put in the prompt')).toBe(false);
  });

  it('keeps the report on screen while the repository picked is read, and reads it again when it failed', async () => {
    const two = { repositories: ['/demo/shop', '/demo/web'] };
    desktop.answers['get-branch-report'] = () => report(two);
    const screen = await open();
    const web = later();
    desktop.answers['get-branch-report'] = web.wait;
    await choose(screen, 'Repository: /demo/shop', '/demo/web');
    expect(words(screen)).toContain('Reading the branch…');
    expect(words(screen)).toContain('Touches the database');
    await web.refuse('git failed');
    expect(words(screen)).toContain('git failed');
    desktop.answers['get-branch-report'] = () => report({ ...two, repository: '/demo/web', risks: [], weakened: [], testFiles: [] });
    await choose(screen, 'Repository: /demo/shop', '/demo/web');
    expect(words(screen)).not.toContain('Touches the database');
    expect(asked('get-branch-report').at(-1)).toEqual(['s1', '/demo/web']);
  });

  it.each([
    ['an older computer', () => desktop.methods.delete('get-branch-report'), 'Update Axiboard on the computer to use this.'],
    ['a computer that is away', goOffline, 'The computer is not connected.'],
  ])('shows nothing of the branch with %s', async (_name, arrange, text) => {
    arrange();
    const screen = await open();
    expect(words(screen)).toContain(text);
    expect(await tap(screen, PROVE)).toBe(false);
  });
});

describe('the proof that the test failed before', () => {
  it('runs nothing before the command is shown, and then the one chosen', async () => {
    const screen = await open();
    await press(screen, PROVE);
    expect(asked('prepare-red-proof')).toEqual([['s1', '/demo/shop']]);
    expect(words(screen)).toContain('npm test');
    expect(asked('run-red-proof')).toEqual([]);
    await choose(screen, 'Command: npm test', 'npm run unit');
    await press(screen, RUN);
    expect(asked('run-red-proof')).toEqual([['s1', 'npm run unit', '/demo/shop']]);
    expect(words(screen)).toContain(RED_PROOF_OUTCOMES['failed-before']);
    expect(words(screen)).toContain('1 failing');
    await unmountAll();
    expect(asked('cancel-red-proof')).toEqual([]);
  });

  it('runs once for two taps, and leaving the page stops it on the computer', async () => {
    const run = later();
    desktop.answers['run-red-proof'] = run.wait;
    const screen = await open();
    await press(screen, PROVE);
    await tapTwice(screen, RUN);
    expect(asked('run-red-proof')).toHaveLength(1);
    expect(words(screen)).toContain('Leaving this page stops the run.');
    await unmountAll();
    expect(asked('cancel-red-proof')).toEqual([[]]);
  });

  it('can be stopped while it runs', async () => {
    desktop.answers['run-red-proof'] = () => new Promise(() => {});
    const screen = await open();
    await press(screen, PROVE);
    await press(screen, RUN);
    await press(screen, 'Stop');
    expect(asked('cancel-red-proof')).toEqual([[]]);
  });

  it('keeps a way to stop the run when the connection was lost, and when the computer is still on one', async () => {
    const run = later();
    desktop.answers['run-red-proof'] = run.wait;
    const screen = await open();
    await press(screen, PROVE);
    await press(screen, RUN);
    goOffline();
    await run.refuse('The connection was lost');
    goOnline();
    await screen.again(<BranchScreen sessionId="s1" />);
    await press(screen, 'Stop the run on the computer');
    expect(asked('cancel-red-proof')).toEqual([[]]);
    expect(words(screen)).not.toContain('Stop the run on the computer');
    desktop.answers['run-red-proof'] = () => ({ error: 'A check is running already.' });
    await press(screen, PROVE);
    await press(screen, RUN);
    expect(words(screen)).toContain('Stop the run on the computer');
    await unmountAll();
    expect(asked('cancel-red-proof')).toEqual([[], []]);
  });

  it('has nothing to stop after a refusal of another kind', async () => {
    desktop.answers['run-red-proof'] = () => ({ error: 'No tests' });
    desktop.answers['prepare-red-proof'] = () => ({ commands: ['npm test'], tests: [], base: 'main' });
    const screen = await open();
    await press(screen, PROVE);
    await press(screen, RUN);
    expect(words(screen)).toContain('No tests');
    await unmountAll();
    expect(asked('cancel-red-proof')).toEqual([]);
  });

  it('is not offered by a computer that cannot run it', async () => {
    desktop.methods.delete('run-red-proof');
    expect(await tap(await open(), PROVE)).toBe(false);
  });
});

describe('the line over a session', () => {
  const bar = () => show(<QualityBar sessionId="s1" />);

  it('leads to the review, the two tries and what the branch changed', async () => {
    desktop.answers['get-agent-reviews'] = () => [{ verdict: 'issues', stale: true }];
    desktop.answers['get-agent-duel'] = () => ({ id: 'd1' });
    const screen = await bar();
    await press(screen, 'Review: issues (outdated)');
    await press(screen, 'Compare the two tries');
    await press(screen, '2 things to look at: what this branch changed');
    expect(mockPush.mock.calls.map(([to]) => (to as { pathname: string }).pathname)).toEqual(['/agents/review', '/agents/duel-compare', '/agents/branch']);
  });

  it('shows nothing where there is nothing, and reads no branch of a terminal', async () => {
    desktop.answers['get-agent-duel'] = () => null;
    desktop.answers['get-agent-reviews'] = () => [];
    desktop.answers['get-projects'] = () => [{ sessions: [{ sessionId: 's1', type: 'terminal' }] }];
    expect(words(await bar())).toBe('');
    expect(asked('get-branch-report')).toEqual([]);
  });

  it('reads the branch again when a turn ends', async () => {
    desktop.answers['get-agent-duel'] = () => null;
    desktop.answers['get-agent-reviews'] = () => [];
    const live = desktop.state.live as Record<string, { busy: boolean }>;
    live.s1 = { busy: true };
    const screen = await bar();
    const before = asked('get-branch-report').length;
    live.s1 = { busy: false };
    await screen.again(<QualityBar sessionId="s1" />);
    await act(async () => {});
    await settle();
    expect(asked('get-branch-report').length).toBe(before + 1);
    delete live.s1;
  });

  it('is empty on an older computer', async () => {
    desktop.methods.clear();
    expect(words(await bar())).toBe('');
    expect(asked('get-agent-duel')).toEqual([]);
  });
});
