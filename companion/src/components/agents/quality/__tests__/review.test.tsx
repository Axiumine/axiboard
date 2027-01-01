// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';

import { asked, desktop, newDesktop, settle, show, unmountAll } from '@/agents/testing/desktop';
import { answerDialog, dialogs, goOffline, later, press, tap, tapTwice, watchAlerts, words } from '@/agents/testing/quality-away';
import { NO_REVIEWER, passOverQuestion } from '@axiboard/shared/agents-quality-words';
import { ReviewScreen } from '../ReviewScreen';
import { useQualityExtra } from '../useQualityExtra';

const mockPush = jest.fn();
jest.mock('@/store/connection', () => jest.requireActual<typeof import('@/agents/testing/quality-away')>('@/agents/testing/quality-away').connection);
jest.mock('expo-router', () => ({ router: { push: (to: unknown) => mockPush(to) }, Stack: { Screen: () => null } }));
jest.mock('@expo/vector-icons/Ionicons', () => ({ __esModule: true, default: () => null }));
jest.mock('react-native-keyboard-controller', () => jest.requireActual('react-native-keyboard-controller/jest'));
jest.mock('@/layout/bottomInset', () => ({ useWindowInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }));

const ASK = 'Ask for the review';
const commit = 'a'.repeat(40);
const profile = (id: string, name: string) => ({ id, name, cli: 'claude', status: 'active', approved: true });
const preview = (over: object = {}) => ({
  provider: 'Anthropic',
  cli: 'claude',
  folder: '/demo/shop',
  folders: ['/demo/shop'],
  sameCli: false,
  clis: [
    { id: 'claude', label: 'Claude Code' },
    { id: 'codex', label: 'Codex' },
  ],
  files: 3,
  chars: 4000,
  masked: 0,
  cut: false,
  landing: null,
  ...over,
});
const verdict = (over: object = {}) => ({
  id: 'r1',
  projectId: 'p',
  folder: '/demo/shop',
  profileId: 'a2',
  profileName: 'Reviewer',
  cli: 'claude',
  branch: 'fix',
  commit,
  dirty: '',
  verdict: 'issues',
  summary: 'The total is wrong\nsecond line',
  findings: [
    { severity: 'high', file: 'cart.ts', line: 4, text: 'off by one' },
    { severity: 'low', file: 'readme.md', line: null, text: 'stale' },
  ],
  at: '2026-01-01T10:00:00Z',
  stale: false,
  ...over,
});

beforeEach(() => {
  newDesktop();
  mockPush.mockClear();
  watchAlerts();
  ['get-agent-profiles', 'preview-agent-review', 'ask-agent-review', 'get-agent-reviews', 'allow-agent-landing'].forEach((method) => desktop.methods.add(method));
  Object.assign(desktop.answers, {
    'get-agent-profiles': () => [profile('a1', 'Builder'), profile('a2', 'Reviewer')],
    'preview-agent-review': () => preview(),
    'ask-agent-review': () => verdict(),
    'get-agent-reviews': () => [],
    'allow-agent-landing': () => true,
  });
});
afterEach(async () => {
  await unmountAll();
  jest.restoreAllMocks();
});

const open = () => show(<ReviewScreen sessionId="s1" />);

describe('asking a review', () => {
  it('shows what goes to whom before anything goes, and sends the session and the reviewer alone', async () => {
    const screen = await open();
    expect(words(screen)).toContain('go to Anthropic');
    expect(asked('ask-agent-review')).toEqual([]);
    await press(screen, ASK);
    expect(asked('preview-agent-review')[0]).toEqual([{ sessionId: 's1', profileId: 'a2' }]);
    expect(asked('ask-agent-review')).toEqual([[{ sessionId: 's1', profileId: 'a2' }]]);
  });

  it('asks about the reviewer, the CLI and the repository on screen', async () => {
    desktop.answers['preview-agent-review'] = ([request]: { cli?: string; folder?: string }[]) => preview({ cli: request.cli ?? 'claude', folder: request.folder ?? '/demo/shop', folders: ['/demo/shop', '/demo/web'] });
    const screen = await open();
    await press(screen, 'Reviewer: Reviewer');
    await press(screen, 'Builder');
    await press(screen, 'CLI of the review: Claude Code');
    await press(screen, 'Codex');
    await press(screen, 'Repository: /demo/shop');
    await press(screen, '/demo/web');
    await press(screen, ASK);
    expect(asked('ask-agent-review')).toEqual([[{ sessionId: 's1', profileId: 'a1', cli: 'codex', folder: '/demo/web' }]]);
  });

  it('keeps the button off while the preview is read again as the page comes back', async () => {
    const first = await open();
    await press(first, ASK);
    const reading = later();
    desktop.answers['preview-agent-review'] = reading.wait;
    await keepReads();
    const again = await open();
    expect(await tap(again, ASK)).toBe(false);
    await reading.answer(preview({ files: 9 }));
    expect(words(again)).toContain('diff of 9 files');
    expect(await tap(again, ASK)).toBe(true);
  });

  it('asks nothing when the preview failed, and says why', async () => {
    desktop.answers['preview-agent-review'] = () => ({ error: 'Nothing changed' });
    const screen = await open();
    expect(words(screen)).toContain('Nothing changed');
    expect(await tap(screen, ASK)).toBe(false);
  });

  it('asks once for two taps, and forgets the refusal of another choice', async () => {
    const sent = later();
    desktop.answers['ask-agent-review'] = sent.wait;
    const screen = await open();
    await tapTwice(screen, ASK);
    expect(asked('ask-agent-review')).toHaveLength(1);
    expect(words(screen)).toContain('Reviewing…');
    await sent.refuse('The CLI is not logged in');
    expect(words(screen)).toContain('The CLI is not logged in');
    await press(screen, 'Reviewer: Reviewer');
    await press(screen, 'Builder');
    expect(words(screen)).not.toContain('The CLI is not logged in');
  });

  it('passes over a rule only after its question, for the commit shown, with a button of its own', async () => {
    const landing = { projectId: 'p', folderPath: '/demo/shop', commit, reason: 'A pass by Reviewer is missing.' };
    desktop.answers['preview-agent-review'] = () => preview({ landing });
    const passed = later();
    desktop.answers['allow-agent-landing'] = passed.wait;
    const screen = await open();
    await press(screen, 'Let it land anyway…');
    expect(dialogs[0]).toMatchObject({ title: 'Review before landing', message: passOverQuestion(landing.reason) });
    expect(asked('allow-agent-landing')).toEqual([]);
    await answerDialog('Cancel');
    expect(asked('allow-agent-landing')).toEqual([]);
    await press(screen, 'Let it land anyway…');
    await answerDialog('Let it land');
    expect(asked('allow-agent-landing')).toEqual([[{ projectId: 'p', folderPath: '/demo/shop', commit }]]);
    expect(words(screen)).not.toContain('Reviewing…');
    await passed.refuse('The branch moved');
    expect(words(screen)).toContain('The branch moved');
  });

  it('shows the verdicts, read again each time, with a trial offered for what was turned down', async () => {
    desktop.methods.add('draft-agent-trial');
    desktop.answers['get-agent-reviews'] = () => [verdict(), verdict({ id: 'r2', verdict: 'pass', summary: '', findings: [], dirty: 'x', stale: true })];
    const screen = await open();
    expect(words(screen)).toContain('cart.ts:4');
    expect(words(screen)).toContain('uncommitted changes');
    expect(words(screen)).toContain('Outdated: the branch changed since this verdict.');
    expect(screen.container.queryAll((node) => node.type === 'Text' && node.children.join('') === 'Save as a trial for…')).toHaveLength(1);
    await keepReads();
    desktop.answers['get-agent-reviews'] = () => [verdict({ summary: 'Judged on the computer' })];
    expect(words(await open())).toContain('Judged on the computer');
  });

  it('names the user once for a verdict passed over', async () => {
    desktop.answers['get-agent-reviews'] = () => [verdict({ verdict: 'override', profileName: 'You', summary: '', findings: [] })];
    const screen = await open();
    expect(words(screen)).toContain('passed over by you');
    expect(words(screen)).not.toContain('You ·');
  });

  it.each([
    ['no agent', () => (desktop.answers['get-agent-profiles'] = () => []), NO_REVIEWER],
    ['an older computer', () => desktop.methods.delete('ask-agent-review'), 'Update Axiboard on the computer to use this.'],
    ['agents that cannot be read', () => (desktop.answers['get-agent-profiles'] = () => ({ error: 'Not readable' })), 'Not readable'],
    ['a computer that is away', goOffline, 'The computer is not connected.'],
  ])('asks nothing with %s', async (_name, arrange, text) => {
    arrange();
    const screen = await open();
    await settle();
    expect(words(screen)).toContain(text);
    expect(await tap(screen, ASK)).toBe(false);
    expect(asked('ask-agent-review')).toEqual([]);
  });
});

describe("the row of a session's menu", () => {
  it('opens the review of an agent session, not of a terminal, and is not there on an older computer', async () => {
    let session: unknown = { sessionId: 's1' };
    const { hook } = jest.requireActual<typeof import('@/agents/testing/desktop')>('@/agents/testing/desktop');
    const got = await hook(() => useQualityExtra(session as never));
    got.current.options[0].onPress();
    expect(mockPush).toHaveBeenCalledWith({ pathname: '/agents/review', params: { sessionId: 's1' } });
    for (const next of [{ sessionId: 's2', type: 'terminal' }, null]) {
      session = next;
      await got.again();
      expect(got.current.options).toEqual([]);
    }
    session = { sessionId: 's1' };
    desktop.methods.delete('ask-agent-review');
    await got.again();
    expect(got.current.options).toEqual([]);
  });
});

/** The screens go, and what was read stays, as in the app when a page is left. */
async function keepReads(): Promise<void> {
  const { queryClient } = jest.requireActual<typeof import('@/remote/query')>('@/remote/query');
  const clear = jest.spyOn(queryClient, 'clear').mockImplementation(() => {});
  await unmountAll();
  clear.mockRestore();
}
