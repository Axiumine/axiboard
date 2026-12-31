// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { Alert } from 'react-native';

import { pressText, textsOf } from '@/activity/testing/press';
import { takeHandoff } from '@/agents/handoff';
import { useLessonsOptions } from '@/agents/learn/useLessonsOptions';
import { asked, desktop, hook, newDesktop, request, settle, show, unmountAll } from '@/agents/testing/desktop';
import { againstComputer } from '@/agents/testing/screens-checks';
import type { Session } from '@/sessions/model';
import { LearningsCard } from '../LearningsCard';
import { useLearnExtra } from '../useLearnExtra';

const mockRouter = { push: jest.fn() };
const mockSetParams = jest.fn();
jest.mock('expo-router', () => ({ router: { push: (to: unknown) => mockRouter.push(to) }, useNavigation: () => ({ setParams: mockSetParams }), Stack: { Screen: () => null }, usePreventRemove: () => {} }));
jest.mock('@/components/composer/ScreenKeyboardSpacer', () => ({ ScreenKeyboardSpacer: () => null }));
jest.mock('react-native-keyboard-controller', () => jest.requireActual('react-native-keyboard-controller/jest'));
jest.mock('@expo/vector-icons/Ionicons', () => ({ __esModule: true, default: () => null }));
jest.mock('@/store/connection', () => jest.requireActual<typeof import('@/agents/testing/desktop')>('@/agents/testing/desktop').connection);

const learning = (subject: string, noted = false) => ({ projectId: 'p', kind: 'repeated-command', subject, detail: '4 times', noted });
const profile = { id: 'a1' } as never;

beforeEach(() => {
  newDesktop();
  mockRouter.push.mockClear();
  mockSetParams.mockClear();
  jest.spyOn(Alert, 'alert').mockImplementation(() => {});
  desktop.methods = new Set(['prepare-agent-learn', 'get-agent-learnings', 'propose-agent-note']);
  Object.assign(desktop.answers, {
    'get-agent-learnings': () => [learning('npm test'), learning('npm run build', true)],
    'get-project-tree': () => ({ projects: [{ id: 'p', name: 'Fernwood Shop' }] }),
    'propose-agent-note': () => ({ ok: true }),
  });
});
afterEach(unmountAll);

describe('what comes back often in the sessions of an agent', () => {
  it('proposes a note of one not noted yet, and turns to the memory', async () => {
    const screen = await show(<LearningsCard profile={profile} />);
    expect(textsOf(screen)).toEqual(expect.arrayContaining(['npm test', 'npm run build', '4 times · Fernwood Shop', 'noted']));
    expect(textsOf(screen).filter((text) => text === 'Propose a note')).toHaveLength(1);
    await pressText(screen, 'Propose a note');
    await settle();
    expect(asked('propose-agent-note')).toEqual([['a1', { projectId: 'p', kind: 'repeated-command', subject: 'npm test' }]]);
    expect(mockSetParams).toHaveBeenCalledWith({ tab: 'memory' });
    expect(againstComputer().refused).toEqual([]);
  });

  it('stays where it is when the computer refuses', async () => {
    desktop.answers['propose-agent-note'] = () => ({ error: 'Too many wait.' });
    await pressText(await show(<LearningsCard profile={profile} />), 'Propose a note');
    await settle();
    expect(Alert.alert).toHaveBeenCalledWith('That did not work', 'Too many wait.');
    expect(mockSetParams).not.toHaveBeenCalled();
  });

  it('is not there with nothing to say or an older computer, and says a failed read', async () => {
    desktop.answers['get-agent-learnings'] = () => [];
    expect(textsOf(await show(<LearningsCard profile={profile} />))).toEqual([]);
    await unmountAll();
    desktop.answers['get-agent-learnings'] = () => ({ error: 'Not read.' });
    expect(textsOf(await show(<LearningsCard profile={profile} />))).toContain('Not read.');
    await unmountAll();
    desktop.methods.clear();
    request.mockClear();
    expect(textsOf(await show(<LearningsCard profile={profile} />))).toEqual([]);
    expect(request.mock.calls.map(([method]) => method)).not.toContain('get-agent-learnings');
  });
});

describe('the ways in from a session and a phase', () => {
  const session = (over: object = {}) => ({ sessionId: 's1', agentId: 'a1', ...over }) as Session;

  it('learns from a session, not from a shell nor with an older computer', async () => {
    const rows = await hook(() => [useLearnExtra(session()).options, useLearnExtra(session({ type: 'terminal' })).options, useLearnExtra(null).options]);
    expect(rows.current.map((options) => options.length)).toEqual([1, 0, 0]);
    rows.current[0][0].onPress();
    expect(mockRouter.push).toHaveBeenCalledWith({ pathname: '/agents/learn', params: { mode: 'session', sessionId: 's1', profileId: 'a1' } });
    desktop.methods.clear();
    expect((await hook(() => useLearnExtra(session()).options)).current).toEqual([]);
  });

  it('draws the lessons of a phase that is done or archived alone', async () => {
    const lessons = (await hook(() => useLessonsOptions('p'))).current;
    expect(lessons({ id: 'ph', title: 'Checkout' })).toEqual([]);
    expect(lessons({ title: 'No id', done: true })).toEqual([]);
    expect(lessons({ id: 'ph', title: 'Old', archivedAt: '2026-01-01' })).toHaveLength(1);
    lessons({ id: 'ph', title: 'Checkout', done: true })[0].onPress();
    expect(mockRouter.push).toHaveBeenCalledWith({ pathname: '/agents/learn', params: { mode: 'lessons', projectId: 'p', phaseId: 'ph' } });
    expect(takeHandoff('learn')).toEqual({ phaseTitle: 'Checkout' });
    desktop.methods.clear();
    expect((await hook(() => useLessonsOptions('p'))).current({ id: 'ph', title: 'x', done: true })).toEqual([]);
  });
});
