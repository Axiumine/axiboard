// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { Pressable, Text } from 'react-native';

import { textsOf } from '@/activity/testing/press';
import { asked, desktop, newDesktop, show, unmountAll } from '@/agents/testing/desktop';
import { shows, tap } from '@/agents/testing/knowledge-actions';
import type { Session } from '@/sessions/model';
import SquadMessagesScreen from '@/app/squad-messages';
import { useLaunchesExtra } from '../useLaunchesExtra';

// From a session's menu to the one it continues, the one that started it, those it started and its squad's messages.

const mockPush = jest.fn();
const mockOpen = jest.fn();
jest.mock('@/store/connection', () => jest.requireActual<typeof import('@/agents/testing/desktop')>('@/agents/testing/desktop').connection);
jest.mock('@/components/Sheet', () => jest.requireActual<typeof import('@/agents/testing/knowledge-actions')>('@/agents/testing/knowledge-actions').sheet);
jest.mock('@/projects/open-session', () => ({ useOpenSession: () => mockOpen }));
jest.mock('@/components/files/MarkdownPreview', () => ({ MarkdownPreview: ({ content }: { content: string }) => jest.requireActual<typeof import('react')>('react').createElement('Text', null, content) }));
jest.mock('@expo/vector-icons/Ionicons', () => ({ __esModule: true, default: () => null }));
jest.mock('expo-router', () => ({
  router: { push: (to: unknown) => mockPush(to) },
  useLocalSearchParams: () => ({ sessionId: 'lead' }),
  Stack: {
    Screen: ({ options }: { options: { headerRight: () => React.ReactNode } }) => options.headerRight(),
  },
}));

const session = (sessionId: string, over: Partial<Session> = {}) => ({ sessionId, name: `Session ${sessionId}`, ...over }) as Session;
const LEAD = session('lead', { squadName: 'lead' });
const SESSIONS = [LEAD, session('tests', { launchedBy: 'lead', squadName: 'tests' }), session('docs', { launchedBy: 'lead' }), session('old')];

function Menu({ of }: { of: Session | null }) {
  const { options, dialog } = useLaunchesExtra(of);
  return (
    <>
      {options.map(({ label, hint, onPress }) => (
        <Pressable key={label} onPress={onPress}>
          <Text>{label}</Text>
          <Text>{`hint: ${hint}`}</Text>
        </Pressable>
      ))}
      {dialog}
    </>
  );
}

beforeEach(() => {
  newDesktop();
  mockPush.mockClear();
  mockOpen.mockClear();
  desktop.methods = new Set(['get-handoffs', 'read-squad-messages']);
  desktop.answers = { 'get-projects': () => [{ folder: 'f', projectPath: '/demo', sessions: SESSIONS }], 'get-handoffs': () => ({ lead: { from: ['gone', 'old'], title: 'Session old' }, docs: { from: ['gone'], title: 'Gone' } }) };
});
afterEach(unmountAll);

describe('the menu of a session', () => {
  it('opens the session it continues, those it started and the messages of its squad', async () => {
    const screen = await show(<Menu of={LEAD} />);
    expect(textsOf(screen)).toEqual(['Open previous session', 'hint: Session old', 'Launched sessions…', 'hint: 2', 'Squad messages', 'hint: undefined']);
    await tap(screen, 'Open previous session');
    expect(mockOpen).toHaveBeenLastCalledWith('old');
    await tap(screen, 'Launched sessions…');
    expect(shows(screen, 'hint: tests')).toBe(true);
    await tap(screen, 'Session docs');
    expect(mockOpen).toHaveBeenLastCalledWith('docs');
    expect(shows(screen, 'sheet: Launched sessions')).toBe(false);
    await tap(screen, 'Launched sessions…');
    await tap(screen, 'Close sheet');
    expect(shows(screen, 'Session docs')).toBe(false);
    await tap(screen, 'Squad messages');
    expect(mockPush).toHaveBeenCalledWith({ pathname: '/squad-messages', params: { sessionId: 'lead' } });
  });

  it('opens the one that started it, and leaves out a previous session that is not listed', async () => {
    const screen = await show(<Menu of={SESSIONS[2]!} />);
    expect(textsOf(screen)).toEqual(['Open launching session', 'hint: Session lead']);
    await tap(screen, 'Open launching session');
    expect(mockOpen).toHaveBeenCalledWith('lead');
  });

  it('has no messages for a session of an app outside Axiboard, nor with an older computer', async () => {
    desktop.methods = new Set();
    expect(textsOf(await show(<Menu of={LEAD} />))).toEqual(['Launched sessions…', 'hint: 2']);
    expect(asked('get-handoffs')).toEqual([]);
    desktop.methods = new Set(['get-handoffs', 'read-squad-messages']);
    expect(textsOf(await show(<Menu of={session('x', { squadName: 'x', launchedFrom: 'Another app' })} />))).toEqual([]);
    expect(textsOf(await show(<Menu of={null} />))).toEqual([]);
  });
});

describe('Squad messages', () => {
  it('shows them as the computer writes them now, and reads them again when asked', async () => {
    let text = 'None yet.';
    desktop.answers['read-squad-messages'] = () => ({ text });
    const screen = await show(<SquadMessagesScreen />);
    expect(shows(screen, 'None yet.')).toBe(true);
    text = 'lead → tests: Go';
    await tap(screen, 'Read the messages again');
    expect(shows(screen, 'lead → tests: Go')).toBe(true);
    expect(asked('read-squad-messages')).toEqual([['lead'], ['lead']]);
  });

  it('says why there are none', async () => {
    desktop.answers['read-squad-messages'] = () => ({ error: 'This session is not in a squad.' });
    expect(shows(await show(<SquadMessagesScreen />), 'This session is not in a squad.')).toBe(true);
  });
});
