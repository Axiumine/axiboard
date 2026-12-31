// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';

import { asked, desktop, newDesktop, settle, show, unmountAll } from '@/agents/testing/desktop';
import { choose, dialogs, goOffline, later, press, tap, valueOf, watchAlerts, words, write } from '@/agents/testing/quality-away';
import { queryClient } from '@/remote/query';
import { LANDING_TITLE } from '@axiboard/shared/agents-quality-words';
import { LandingSettings } from '../LandingSettings';
import { ResumeNote } from '../ResumeNote';

jest.mock('@/store/connection', () => jest.requireActual<typeof import('@/agents/testing/quality-away')>('@/agents/testing/quality-away').connection);
jest.mock('expo-router', () => ({ router: { push: () => {} }, Stack: { Screen: () => null } }));
jest.mock('@expo/vector-icons/Ionicons', () => ({ __esModule: true, default: () => null }));
jest.mock('react-native-keyboard-controller', () => jest.requireActual('react-native-keyboard-controller/jest'));
jest.mock('@/layout/bottomInset', () => ({ useWindowInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }));

const profile = (id: string, name: string, over: object = {}) => ({ id, name, status: 'active', approved: true, ...over });
const PATHS = 'Paths, as a glob';
const EVERY = 'Reviewer of every change';
let rules: { pattern: string; profileId: string }[];

beforeEach(() => {
  newDesktop();
  watchAlerts();
  rules = [{ pattern: 'src/**', profileId: 'a3' }];
  ['get-agent-profiles', 'get-agent-landing-settings', 'set-agent-landing-rules', 'get-agent-resume-note', 'dismiss-agent-resume-note', 'get-sessions-later'].forEach((method) => desktop.methods.add(method));
  Object.assign(desktop.answers, {
    'get-agent-profiles': () => [profile('a1', 'Builder'), profile('a2', 'Reviewer'), profile('a3', 'Paused one', { status: 'paused' })],
    'get-agent-landing-settings': () => ({ rules, roles: {} }),
    'set-agent-landing-rules': ([, next]: [string, typeof rules]) => (rules = next),
    'get-sessions-later': () => ({ isOn: true, bySession: {} }),
  });
});
afterEach(async () => {
  await unmountAll();
  jest.restoreAllMocks();
});

const open = () => show(<LandingSettings projectId="p" />);

describe('the reviews a project asks before a change lands', () => {
  it('saves a path rule and the reviewer of every change, and neither drops the other', async () => {
    const screen = await open();
    expect(words(screen)).toContain('(cannot start)');
    await write(screen, PATHS, '  src/api/**  ');
    await choose(screen, 'Reviewer of these paths: Add a reviewer…', 'Reviewer');
    expect(valueOf(screen, PATHS)).toBe('');
    await choose(screen, `${EVERY}: Nobody`, 'Builder');
    expect(asked('set-agent-landing-rules')).toEqual([
      [
        'p',
        [
          { pattern: 'src/**', profileId: 'a3' },
          { pattern: 'src/api/**', profileId: 'a2' },
        ],
      ],
      [
        'p',
        [
          { pattern: 'src/**', profileId: 'a3' },
          { pattern: 'src/api/**', profileId: 'a2' },
          { pattern: '', profileId: 'a1' },
        ],
      ],
    ]);
    await press(screen, 'Remove the rule of src/**');
    expect(rules.map((rule) => rule.pattern)).toEqual(['src/api/**', '']);
    await choose(screen, `${EVERY}: Builder`, 'Nobody');
    expect(rules.map((rule) => rule.pattern)).toEqual(['src/api/**']);
  });

  it('takes no change while the rules are being read again after one', async () => {
    const screen = await open();
    const reread = later();
    desktop.answers['get-agent-landing-settings'] = reread.wait;
    await write(screen, PATHS, 'docs/**');
    await choose(screen, 'Reviewer of these paths: Add a reviewer…', 'Reviewer');
    expect(await tap(screen, 'Remove the rule of src/**')).toBe(false);
    expect(await tap(screen, `${EVERY}: Nobody`)).toBe(false);
    await reread.answer({ rules, roles: {} });
    expect(await tap(screen, 'Remove the rule of src/**')).toBe(true);
  });

  it('keeps the paths written when the computer refuses them, and saves nothing without a reviewer or paths', async () => {
    desktop.answers['set-agent-landing-rules'] = () => ({ error: 'Too many rules' });
    const screen = await open();
    await choose(screen, 'Reviewer of these paths: Add a reviewer…', 'Reviewer');
    await choose(screen, 'Reviewer of these paths: Add a reviewer…', 'Add a reviewer…');
    expect(asked('set-agent-landing-rules')).toEqual([]);
    await write(screen, PATHS, 'docs/**');
    await choose(screen, 'Reviewer of these paths: Add a reviewer…', 'Reviewer');
    expect(valueOf(screen, PATHS)).toBe('docs/**');
    expect(dialogs.at(-1)?.message).toBe('Too many rules');
  });

  it('changes nothing offline, or from a list that could not be read again', async () => {
    const screen = await open();
    desktop.answers['get-agent-landing-settings'] = () => ({ error: 'Busy' });
    await act(async () => void queryClient.invalidateQueries({ queryKey: ['agent'] }));
    await settle();
    expect(words(screen)).toContain('Busy');
    expect(await tap(screen, 'Remove the rule of src/**')).toBe(false);
    goOffline();
    await screen.again(<LandingSettings projectId="p" />);
    expect(await tap(screen, 'Remove the rule of src/**')).toBe(false);
  });

  it.each([
    ['an older computer', () => desktop.methods.delete('get-agent-landing-settings')],
    ['no agent and no rule', () => ((desktop.answers['get-agent-profiles'] = () => []), (rules = []))],
  ])('is not there with %s', async (_name, arrange) => {
    arrange();
    expect(words(await open())).not.toContain(LANDING_TITLE);
  });
});

const note = { note: 'Check the totals', lastSentence: 'Done.', files: ['cart.ts'], pullRequests: [{ url: 'https://example.test/pr/1', state: 'OPEN' }] };

describe('the note of a session back from Later', () => {
  it('shows what was left, and is put away for good only if the computer took it', async () => {
    desktop.answers['get-agent-resume-note'] = () => note;
    desktop.answers['dismiss-agent-resume-note'] = () => ({ error: 'Not now' });
    const screen = await show(<ResumeNote sessionId="s1" />);
    for (const text of ['Your note: Check the totals', 'Last said: Done.', 'Files: cart.ts', 'https://example.test/pr/1 · open']) expect(words(screen)).toContain(text);
    await press(screen, 'Got it');
    expect(words(screen)).toContain('Back from Later');
    desktop.answers['dismiss-agent-resume-note'] = () => true;
    await press(screen, 'Got it');
    expect(words(screen)).toBe('');
    expect(asked('dismiss-agent-resume-note')).toEqual([['s1'], ['s1']]);
  });

  it('is shown again when the session comes back from Later another time', async () => {
    desktop.answers['get-agent-resume-note'] = () => note;
    desktop.answers['dismiss-agent-resume-note'] = () => true;
    const screen = await show(<ResumeNote sessionId="s1" />);
    await press(screen, 'Got it');
    desktop.answers['get-sessions-later'] = () => ({ isOn: true, bySession: { s1: { until: 123 } } });
    await act(async () => void queryClient.invalidateQueries({ queryKey: ['sessions-later'] }));
    await act(async () => void queryClient.invalidateQueries());
    await settle();
    expect(words(screen)).toContain('Back from Later');
  });

  it('shows only what the note holds, and nothing without one', async () => {
    desktop.answers['get-agent-resume-note'] = () => ({ note: '', lastSentence: '', files: [], pullRequests: [] });
    expect(words(await show(<ResumeNote sessionId="s1" />))).not.toContain('Your note');
    await unmountAll();
    desktop.answers['get-agent-resume-note'] = () => null;
    expect(words(await show(<ResumeNote sessionId="s2" />))).toBe('');
  });
});
