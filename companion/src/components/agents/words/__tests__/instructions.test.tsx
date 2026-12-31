// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { act } from 'react';

import { pressLabel, pressText, textsOf } from '@/activity/testing/press';
import { asked, desktop, newDesktop, settle, show, unmountAll } from '@/agents/testing/desktop';
import { computer, fire, later, nav, profile, propsOf, resetNav, type Screen, tapTwice, type, watchAlerts } from '@/agents/testing/roster-words';
import { dropDraft, hasDraft } from '@/agents/words/drafts';
import { InstructionsTab } from '@/components/agents/words/InstructionsTab';
import type { AgentProfile } from '@axiboard/shared/agent-profile';

let mockOnComputer = false;
// Defined, not spread: a spread would read the value once.
jest.mock('@/shell/words', () => Object.defineProperty({ ...jest.requireActual<object>('@/shell/words') }, 'ON_COMPUTER', { get: () => mockOnComputer }));
jest.mock('react-native-keyboard-controller', () => jest.requireActual('react-native-keyboard-controller/jest'));
jest.mock('@/layout/bottomInset', () => ({ useWindowInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }));
jest.mock('@/shell/pointer', () => ({ ...jest.requireActual<object>('@/shell/pointer'), menuPlace: () => null }));
jest.mock('expo-router', () => jest.requireActual<typeof import('@/agents/testing/roster-words')>('@/agents/testing/roster-words').expoRouter);
jest.mock('@expo/vector-icons/Ionicons', () => ({ __esModule: true, default: () => null }));
jest.mock('@/store/connection', () => jest.requireActual<typeof import('@/agents/testing/desktop')>('@/agents/testing/desktop').connection);
jest.mock('@/store/prefs', () => ({ loadPrefs: () => ({}), savePrefs: () => {} }));
jest.mock('@/projects/queries', () => ({ useProjectTree: () => ({ data: { projects: [{ id: 'p', name: 'lantern-infra', status: 'active' }] } }) }));

const SAVED = 'Read the diff.';
const proposal = (instructions: string, over: object = {}) => ({ profileId: 'a1', instructions, by: 'user', sourceSessionId: null, at: '2026-12-01T00:00:00Z', ...over });
const editable = (over: Record<string, (params: any[]) => unknown> = {}) =>
  computer({
    'get-agent-trials': () => ({ proposal: null, run: null }),
    'get-agent-revisions': () => [
      { revision: 2, instructions: SAVED, at: new Date().toISOString(), by: 'user' },
      { revision: 1, instructions: '', at: new Date().toISOString(), by: 'user' },
    ],
    'get-agent-context': ([, projectId]) => ({ text: `You are Reviewer.${projectId ? '\n\n## What you remember\nTotals.' : ''}\n\nTake with care.` }),
    'update-agent-profile': ([, change]) => profile(change as Partial<AgentProfile>),
    'propose-agent-instructions': () => ({}),
    'decide-agent-proposal': () => ({}),
    'restore-agent-revision': () => profile({ instructions: '', revision: 3 }),
    ...over,
  });
const tab = (over: Partial<AgentProfile> = {}) => <InstructionsTab profile={profile(over)} row={undefined} reload={() => {}} />;
const open = (over: Partial<AgentProfile> = {}) => show(tab(over));
const field = (screen: Screen) => propsOf(screen, 'Instructions', 'onChangeText')!;
const off = (screen: Screen, label: string) => propsOf(screen, label)?.disabled === true;

beforeEach(() => {
  newDesktop();
  resetNav();
  mockOnComputer = false;
});
afterEach(async () => {
  await unmountAll();
  dropDraft('a1');
  jest.restoreAllMocks();
});

describe('the instructions of an agent', () => {
  it('are saved with Save, once, only when changed', async () => {
    const answer = later<AgentProfile>();
    editable({ 'update-agent-profile': () => answer.promise });
    const screen = await open();
    expect(textsOf(screen)).toEqual(expect.arrayContaining(['Saved · version 2', 'History', 'See the exact text']));
    expect(textsOf(screen)).not.toContain('Discard');
    expect(field(screen).maxLength).toBe(20_000);
    expect(field(screen).placeholder).toContain('CLAUDE.md');
    expect(await pressText(screen, 'Save')).toBe(false);
    await type(screen, 'Instructions', 'Read it all.');
    expect(textsOf(screen)).toContain('Unsaved changes');
    await tapTwice(screen, 'Save');
    await act(async () => answer.give(profile({ instructions: 'Read it all.' })));
    await settle();
    expect(asked('update-agent-profile')).toEqual([['a1', { instructions: 'Read it all.' }]]);
  });

  it('that are not saved stay when the tab is left and opened again, until Discard', async () => {
    editable();
    let screen = await open();
    await type(screen, 'Instructions', 'Half written');
    await unmountAll();
    screen = await open();
    expect(field(screen).value).toBe('Half written');
    await pressText(screen, 'Discard');
    expect([field(screen).value, hasDraft('a1')]).toEqual([SAVED, false]);
  });

  it('stay on screen when the save is refused', async () => {
    const alerts = watchAlerts();
    editable({ 'update-agent-profile': () => ({ error: 'Unsafe characters.' }) });
    const screen = await open();
    await type(screen, 'Instructions', 'Half written');
    await pressText(screen, 'Save');
    await settle();
    expect(alerts.last()).toEqual(['The instructions are not saved.', 'Unsafe characters.']);
    expect(field(screen).value).toBe('Half written');
  });

  it('warn when the computer saved others after the writing began', async () => {
    editable();
    const screen = await open();
    await type(screen, 'Instructions', 'Mine');
    const warning = 'The saved instructions changed after you began: Save replaces them with yours, Discard shows them.';
    expect(textsOf(screen)).not.toContain(warning);
    await screen.again(tab({ instructions: 'Theirs', revision: 3 }));
    expect(textsOf(screen)).toContain(warning);
    expect(field(screen).value).toBe('Mine');
  });

  it('are kept and not sent while offline', async () => {
    editable();
    const screen = await open();
    await type(screen, 'Instructions', 'Offline words');
    desktop.state.status = { state: 'offline' };
    await screen.again(tab());
    expect(textsOf(screen)).toContain('The computer is not connected. What you write is kept here.');
    expect(await pressText(screen, 'Save')).toBe(false);
    expect(off(screen, 'Try it first')).toBe(true);
    expect(hasDraft('a1')).toBe(true);
  });

  it('wait as a proposal with Try it first', async () => {
    editable();
    const screen = await open();
    await type(screen, 'Instructions', 'Try me');
    await pressText(screen, 'Try it first');
    await settle();
    expect(asked('propose-agent-instructions')).toEqual([['a1', 'Try me']]);
    expect(asked('update-agent-profile')).toEqual([]);
    expect(hasDraft('a1')).toBe(false);
  });

  it('are saved with Cmd or Ctrl and S in Axiboard Remote alone', async () => {
    editable();
    const screen = await open();
    await type(screen, 'Instructions', 'By key');
    const preventDefault = jest.fn();
    const key = (name: string, more: object) => fire(screen, 'Instructions', 'onKeyPress', { nativeEvent: { key: name, ...more }, preventDefault });
    await key('s', { metaKey: true });
    mockOnComputer = true;
    await key('s', {});
    await key('a', { ctrlKey: true });
    expect(asked('update-agent-profile')).toEqual([]);
    await key('s', { ctrlKey: true });
    expect(asked('update-agent-profile')).toEqual([['a1', { instructions: 'By key' }]]);
    expect(preventDefault).toHaveBeenCalledTimes(1);
  });
});

describe('a change that waits', () => {
  it('is not there without one', async () => {
    editable();
    expect(textsOf(await open())).not.toContain('A change of the instructions');
  });

  it('shows the difference and takes one yes or no', async () => {
    const answer = later();
    editable({ 'get-agent-trials': () => ({ proposal: proposal('Read the tests.'), run: null }), 'decide-agent-proposal': () => answer.promise });
    const screen = await open();
    expect(textsOf(screen)).toEqual(expect.arrayContaining(['yours, to try first', 'Not tried yet. It is not used until you accept it.']));
    expect(textsOf(screen).join('\n')).toContain('Read the tests.');
    await pressText(screen, 'Accept');
    expect(await pressText(screen, 'Accept')).toBe(false);
    expect(await pressText(screen, 'Discard')).toBe(false);
    await act(async () => answer.give({}));
    await settle();
    expect(asked('decide-agent-proposal')).toEqual([['a1', true]]);
    await pressText(screen, 'Discard');
    await settle();
    expect(asked('decide-agent-proposal').at(-1)).toEqual(['a1', false]);
  });

  it('says who proposed it and what the trials said, and leads to them', async () => {
    desktop.answers['get-projects'] = () => [];
    editable({ 'get-agent-trials': () => ({ proposal: proposal('New.', { sourceSessionId: 's9', by: 'session' }), run: { state: 'done', proposalAt: '2026-12-01T00:00:00Z', results: [], cases: 4 } }) });
    desktop.answers['get-projects'] = () => [{ sessions: [{ sessionId: 's9', name: 'Basket fix' }] }];
    const screen = await open();
    expect(textsOf(screen)).toEqual(expect.arrayContaining(['proposed by “Basket fix”', 'Trials: from 0/4 to 0/4.']));
    await pressText(screen, 'Trials');
    expect(nav.setParams).toHaveBeenCalledWith({ tab: 'trials' });
  });

  // Past what a difference can follow only "Too many changes" showed, above Accept.
  it('shows the whole new text when the difference is too long to follow', async () => {
    const lines = (word: string) => Array.from({ length: 1600 }, (_, at) => `${word} ${at}`).join('\n');
    editable({ 'get-agent-trials': () => ({ proposal: proposal(lines('new')), run: null }) });
    const screen = await open({ instructions: lines('old') });
    expect(textsOf(screen)).toContain(lines('new'));
  });

  it('says there is no difference', async () => {
    editable({ 'get-agent-trials': () => ({ proposal: proposal(SAVED), run: null }) });
    expect(textsOf(await open())).toContain('No difference.');
  });
});

describe('the history of the instructions', () => {
  const history = async () => {
    const screen = await open();
    await pressText(screen, 'History');
    await settle();
    return screen;
  };

  it('shows each version, what changed since, and restores one', async () => {
    editable();
    const screen = await history();
    await pressText(screen, 'Version 2');
    expect(textsOf(screen)).not.toContain('Restore this version');
    await pressText(screen, 'Version 1');
    expect(textsOf(screen)).toContain('Empty.');
    await pressText(screen, 'See what changed since');
    expect(textsOf(screen)).toContain('See the text');
    await pressText(screen, 'See the text');
    await pressText(screen, 'Restore this version');
    await settle();
    expect(asked('restore-agent-revision')).toEqual([['a1', 1]]);
    await pressText(screen, 'Version 1');
    expect(textsOf(screen)).not.toContain('Empty.');
  });

  it('gives up what is not saved only after a yes', async () => {
    const alerts = watchAlerts();
    editable();
    const screen = await open();
    await type(screen, 'Instructions', 'Unsaved');
    await pressText(screen, 'History');
    await settle();
    await pressText(screen, 'Version 1');
    await pressText(screen, 'Restore this version');
    expect(alerts.last()[0]).toBe('Put version 1 back and give up the changes you have not saved?');
    expect(asked('restore-agent-revision')).toEqual([]);
    await alerts.press('OK');
    expect(asked('restore-agent-revision')).toEqual([['a1', 1]]);
    expect(hasDraft('a1')).toBe(false);
  });

  it('keeps what is not saved when the restore is refused', async () => {
    const alerts = watchAlerts();
    editable({ 'restore-agent-revision': () => ({ error: 'Gone.' }) });
    const screen = await open();
    await type(screen, 'Instructions', 'Unsaved');
    await pressText(screen, 'History');
    await settle();
    await pressText(screen, 'Version 1');
    await pressText(screen, 'Restore this version');
    await alerts.press('OK');
    expect(hasDraft('a1')).toBe(true);
  });

  it('turns while read, says why not, says offline, and closes', async () => {
    editable({ 'get-agent-revisions': () => ({ error: 'No versions.' }) });
    let screen = await history();
    expect(textsOf(screen).join('\n')).toContain('No versions.');
    await pressText(screen, 'Close');
    expect(textsOf(screen)).not.toContain('Close');
    newDesktop();
    editable({ 'get-agent-revisions': () => new Promise(() => {}) });
    screen = await history();
    expect(screen.container.queryAll((node) => node.type === 'ActivityIndicator')).toHaveLength(1);
    newDesktop();
    editable();
    desktop.state.status = { state: 'offline' };
    screen = await history();
    expect(textsOf(screen)).toContain('The computer is not connected.');
  });
});

describe('the exact text', () => {
  it('is what the computer says for the project picked, with what each part weighs', async () => {
    editable();
    const screen = await open();
    expect(asked('get-agent-context')).toEqual([]);
    await pressText(screen, 'See the exact text');
    await settle();
    expect(textsOf(screen)).toContain('You are Reviewer.\n\nTake with care.');
    await pressLabel(screen, 'Project: No project');
    await pressText(screen, 'lantern-infra');
    await settle();
    expect(asked('get-agent-context')).toEqual([
      ['a1', null],
      ['a1', 'p'],
    ]);
    expect(textsOf(screen)).toContain('Memory');
    await pressText(screen, 'Close');
    expect(textsOf(screen)).not.toContain('Memory');
  });
});
