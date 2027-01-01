// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The editor of a squad and the import of a JSON file, on a device.
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';

import { textsOf } from '@/activity/testing/press';
import { asked, newDesktop, show, unmountAll } from '@/agents/testing/desktop';
import { shows, tap } from '@/agents/testing/knowledge-actions';
import { nav, propsOf, resetNav, type, watchAlerts } from '@/agents/testing/roster-words';
import { member, squad, withSquads } from '@/agents/testing/squads';
import ImportJsonRoute from '@/app/agents/import-json';
import SquadRoute from '@/app/agents/squad';

jest.mock('react-native-keyboard-controller', () => jest.requireActual('react-native-keyboard-controller/jest'));
jest.mock('@/layout/bottomInset', () => ({ useWindowInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }));
jest.mock('expo-router', () => jest.requireActual<typeof import('@/agents/testing/roster-words')>('@/agents/testing/roster-words').expoRouter);
jest.mock('@expo/vector-icons/Ionicons', () => ({ __esModule: true, default: () => null }));
jest.mock('@/store/connection', () => jest.requireActual<typeof import('@/agents/testing/desktop')>('@/agents/testing/desktop').connection);
jest.mock('@/components/Sheet', () => jest.requireActual<typeof import('@/agents/testing/knowledge-actions')>('@/agents/testing/knowledge-actions').sheet);
jest.mock('@/components/ConnectionBanner', () => ({ ConnectionBanner: () => null }));
jest.mock('@/store/prefs', () => ({ loadPrefs: () => ({}), savePrefs: () => {} }));
jest.mock('@/components/composer/ScreenKeyboardSpacer', () => ({ ScreenKeyboardSpacer: () => null }));
jest.mock('@/projects/queries', () => ({ useProjectTree: () => ({ data: { projects: [] } }) }));
jest.mock('expo-clipboard', () => ({ setStringAsync: async () => {} }));
let mockPicked: () => Promise<string | null> = async () => null;
jest.mock('@/files/json-file', () => ({ shareJson: async () => {}, pickJson: () => mockPicked() }));

beforeEach(() => {
  newDesktop();
  resetNav();
  mockPicked = async () => null;
});
afterEach(async () => {
  await unmountAll();
  jest.restoreAllMocks();
});

describe('the editor of a squad', () => {
  it('makes one of agents of the catalog, of the user’s and of a squad', async () => {
    withSquads();
    const screen = await show(<SquadRoute />);
    expect(nav.titles).toContain('Create squad');
    await type(screen, 'Name', 'Money team');
    await type(screen, 'What it is for', 'Looks at money');
    const add = async (name: string) => {
      await tap(screen, 'Add a member…');
      await tap(screen, name);
    };
    await tap(screen, 'Add a member…');
    expect(textsOf(screen)).toEqual(expect.arrayContaining(['Squads', 'Made by you', 'Code', 'Money', 'You do not let sessions call it.']));
    await type(screen, 'Search agents and squads', 'nothing');
    expect(shows(screen, 'No agent matches your search.')).toBe(true);
    await type(screen, 'Search agents and squads', 'money');
    expect(shows(screen, 'Draft writer')).toBe(false);
    await tap(screen, 'Analyst');
    await add('Draft writer');
    await add('Bug squad');
    await type(screen, 'Its part in the squad: Analyst', 'Reads');
    await type(screen, 'How they work together', 'In turn.');
    expect(nav.leave).not.toBeNull();
    await tap(screen, 'Save');
    expect(asked('save-agent-squad')).toEqual([
      [
        null,
        {
          name: 'Money team',
          purpose: 'Looks at money',
          how: 'In turn.',
          members: [
            { agent: 'analyst', part: 'Reads' },
            { agent: 'o1', part: '' },
            { squad: 'bug-squad', part: '' },
          ],
        },
      ],
    ]);
    expect(nav.back).toHaveBeenCalledTimes(1);
    expect(nav.leave).toBeNull();
  });

  it('changes the order and the members of one there is; what is refused stays on screen', async () => {
    const members = [member('debugger', 'Debugger'), member('tester', 'Tester', { problem: 'It is archived.' })];
    withSquads({ 'get-agent-squads': () => ({ squads: [squad({ members })], changedDefaults: 0, leadCli: 'claude' }), 'save-agent-squad': () => ({ error: 'A squad has from 2 to 6 members' }) });
    nav.params = { id: 'bug-squad' };
    const screen = await show(<SquadRoute />);
    expect(nav.leave).toBeNull();
    expect(shows(screen, 'It is archived.')).toBe(true);
    await tap(screen, 'Move Tester up');
    await tap(screen, 'Move Tester down');
    await tap(screen, 'Move Tester up');
    await tap(screen, 'Remove Debugger');
    await tap(screen, 'Save');
    expect(asked('save-agent-squad')[0]).toMatchObject(['bug-squad', { members: [{ agent: 'tester' }] }]);
    expect(shows(screen, 'A squad has from 2 to 6 members')).toBe(true);
    expect(nav.back).not.toHaveBeenCalled();
    const alerts = watchAlerts();
    const repeat = jest.fn();
    nav.leave!({ repeat });
    await alerts.press('Discard');
    expect(repeat).toHaveBeenCalled();
  });

  it('takes six members at most', async () => {
    withSquads({ 'get-agent-squads': () => ({ squads: [squad({ members: [1, 2, 3, 4, 5, 6].map((n) => member(`m${n}`, `Member ${n}`)) })], changedDefaults: 0, leadCli: 'claude' }) });
    nav.params = { id: 'bug-squad' };
    const screen = await show(<SquadRoute />);
    expect(shows(screen, 'A squad has 6 members at most.')).toBe(true);
    expect(shows(screen, 'Add a member…')).toBe(false);
  });

  it('says when the squad is gone or cannot be read', async () => {
    withSquads();
    nav.params = { id: 'lost' };
    expect(textsOf(await show(<SquadRoute />))).toContain('This squad is not there any more.');
    await unmountAll();
    withSquads({ 'get-agent-squads': () => ({ error: 'No disk' }) });
    expect(textsOf(await show(<SquadRoute />))).toContain('No disk');
  });
});

const item = { what: 'squad', id: 'money', name: 'Money', status: 'new', files: [{ path: 'money.md', text: 'The text' }], warnings: ['It names a command'], notes: ['It joins the list'] };
const PREVIEW = { token: 't1', items: [item, { ...item, what: 'agent', id: 'x', name: 'X agent', files: [], warnings: [], notes: [] }, { ...item, id: 'same', name: 'Same one', status: 'same' }], wrong: [{ what: 'squad', name: 'Bad', reason: 'It has one member' }] };

describe('the import of a JSON', () => {
  it('shows what a pasted text brings, then imports what was shown', async () => {
    withSquads({ 'read-agents-file': () => PREVIEW, 'import-agents-file': () => ({ agents: 1, squads: 1 }) });
    const screen = await show(<ImportJsonRoute />);
    expect(propsOf(screen, 'Read it')!.disabled).toBe(true);
    await type(screen, 'Or paste the JSON here', '{"squads":[]}');
    await tap(screen, 'Read it');
    expect(asked('read-agents-file')).toEqual([['{"squads":[]}']]);
    expect(textsOf(screen)).toEqual(expect.arrayContaining(['2 new · 1 as they are here already · 1 not imported', 'Bad: It has one member', 'Money', 'It names a command', 'An agent that comes from a file waits for your approval before it works.']));
    expect(shows(screen, 'Same one')).toBe(false);
    await tap(screen, 'Import');
    expect(asked('import-agents-file')).toEqual([['t1']]);
    expect(shows(screen, 'Imported 1 squad and 1 agent.')).toBe(true);
    await tap(screen, 'Close');
    expect(nav.back).toHaveBeenCalled();
  });

  it('reads a file of the device, and says why one is not read or not imported', async () => {
    let read: unknown = { error: 'This is not JSON.' };
    withSquads({ 'read-agents-file': () => read, 'import-agents-file': () => ({ error: 'Something changed since you read the file.' }) });
    const screen = await show(<ImportJsonRoute />);
    await tap(screen, 'Choose a file…');
    expect(asked('read-agents-file')).toEqual([]);
    mockPicked = async () => {
      throw new Error('This file is too large for a list of agents or of squads.');
    };
    await tap(screen, 'Choose a file…');
    expect(shows(screen, 'This file is too large for a list of agents or of squads.')).toBe(true);
    mockPicked = async () => 'words';
    await tap(screen, 'Choose a file…');
    expect(shows(screen, 'This is not JSON.')).toBe(true);
    read = { token: 't2', items: [{ ...item, status: 'same' }], wrong: [] };
    await tap(screen, 'Choose a file…');
    expect(propsOf(screen, 'Import')!.disabled).toBe(true);
    await tap(screen, 'Choose another');
    read = PREVIEW;
    await tap(screen, 'Choose a file…');
    await tap(screen, 'Import');
    expect(shows(screen, 'Something changed since you read the file.')).toBe(true);
  });
});
