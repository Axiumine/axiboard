// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { Alert } from 'react-native';

import { pressLabel, pressText, textsOf } from '@/activity/testing/press';
import { putHandoff } from '@/agents/handoff';
import { asked, desktop, newDesktop, request, settle, show, unmountAll } from '@/agents/testing/desktop';
import { field, held, isOff, type } from '@/agents/testing/screens';
import { againstComputer } from '@/agents/testing/screens-checks';
import LearnRoute from '@/app/agents/learn';
import { LearnScreen } from '../LearnScreen';

const mockRouter = { replace: jest.fn(), back: jest.fn() };
/** The guard of the page, as Expo Router holds it: on or not, and what it asks when the page is left. */
let mockGuard: { isOn: boolean; leave: (event: { repeat: () => void }) => void };
let mockParams: Record<string, string> = {};
jest.mock('expo-router', () => ({
  router: { push: jest.fn(), replace: (to: unknown) => mockRouter.replace(to), back: () => mockRouter.back() },
  Stack: { Screen: () => null },
  useLocalSearchParams: () => mockParams,
  usePreventRemove: (isOn: boolean, leave: (event: { repeat: () => void }) => void) => {
    mockGuard = { isOn, leave };
  },
}));
jest.mock('react-native-keyboard-controller', () => jest.requireActual('react-native-keyboard-controller/jest'));
jest.mock('@expo/vector-icons/Ionicons', () => ({ __esModule: true, default: () => null }));
jest.mock('@/layout/bottomInset', () => ({ useWindowInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }));
jest.mock('@/store/connection', () => jest.requireActual<typeof import('@/agents/testing/desktop')>('@/agents/testing/desktop').connection);
jest.mock('@/components/ConnectionBanner', () => ({ ConnectionBanner: () => null }));
jest.mock('@/components/composer/ScreenKeyboardSpacer', () => ({ ScreenKeyboardSpacer: () => null }));

const preview = (over: object = {}) => ({ jobId: 'job1', cli: 'claude', clis: ['claude', 'codex'], account: 'Work', provider: 'Anthropic', text: 'THE TEXT THAT GOES', characters: 1200, tokens: 300, masked: 1, ...over });
let result: object;

beforeEach(() => {
  newDesktop();
  mockParams = {};
  mockRouter.replace.mockClear();
  mockRouter.back.mockClear();
  jest.spyOn(Alert, 'alert').mockImplementation(() => {});
  desktop.methods = new Set(['prepare-agent-learn', 'send-agent-learn', 'cancel-agent-learn', 'apply-agent-learn', 'create-agent-profile', 'save-agent-skill', 'get-agent-profiles', 'get-agent-sessions']);
  result = { kind: 'proposals', profileId: 'a1', items: [], skipped: 0 };
  Object.assign(desktop.answers, {
    'get-agent-profiles': () => [
      { id: 'a0', name: 'Paused', status: 'paused' },
      { id: 'a1', name: 'Reviewer', status: 'active' },
      { id: 'a2', name: 'Night triage', status: 'active' },
    ],
    'get-agent-sessions': (params: any[]) => ({ rows: params[0] === 'a1' ? [{ sessionId: 's1', title: 'Basket' }] : [{ sessionId: 's2', title: '' }], total: 1 }),
    'get-projects': () => [{ folder: 'f', sessions: [{ sessionId: 's1' }, { sessionId: 's3', runtime: 'claude', name: 'Other talk' }, { sessionId: 'sh', type: 'terminal' }] }],
    'get-project-tree': () => ({
      projects: [
        { id: 'z', name: 'Tidewater API' },
        { id: 'p', name: 'Fernwood Shop' },
        { id: 'd', name: 'Attic', status: 'done' },
      ],
    }),
    'get-project-plan': () => ({ plan: { phases: [{ id: 'ph1', title: 'Checkout' }] } }),
    'prepare-agent-learn': (params: any[]) => preview(params[0].cli ? { cli: params[0].cli, provider: 'OpenAI' } : {}),
    'send-agent-learn': () => result,
    'cancel-agent-learn': () => ({ ok: true }),
    'apply-agent-learn': () => ({ ok: true, profileId: 'a9' }),
    'create-agent-profile': () => ({ id: 'a9' }),
    'save-agent-skill': () => ({ ok: true }),
  });
});
afterEach(unmountAll);

async function go(screen: Awaited<ReturnType<typeof show>>, label: string) {
  await pressText(screen, label);
  await settle();
}
/** From the setup to the answer: what is shown first, then Send. */
async function ask(screen: Awaited<ReturnType<typeof show>>) {
  await go(screen, 'Continue');
  await go(screen, 'Send');
}

describe('nothing is sent before it is seen', () => {
  it('shows who gets the text and the text itself, then sends on Send alone', async () => {
    const screen = await show(<LearnScreen mode="tidy" profileId="a1" />);
    expect(asked('prepare-agent-learn')).toEqual([]);
    await go(screen, 'Continue');
    expect(asked('send-agent-learn')).toEqual([]);
    expect(textsOf(screen)).toEqual(expect.arrayContaining(['With Work. The text goes to Anthropic.']));
    expect(textsOf(screen).join('\n')).toContain('1,200 characters, about 300 tokens. 1 secret masked.');
    await go(screen, 'Show the text that is sent');
    expect(textsOf(screen)).toContain('THE TEXT THAT GOES');
    await go(screen, 'Send');
    expect(asked('send-agent-learn')).toEqual([['job1']]);
    expect(againstComputer().refused).toEqual([]);
  });

  it('prepares again for another CLI, forgets the first question, and not for the same one', async () => {
    const screen = await show(<LearnScreen mode="tidy" profileId="a1" />);
    await go(screen, 'Continue');
    await pressLabel(screen, 'Asked to: Claude Code');
    // The line of the sheet that says it is the one chosen.
    await go(screen, 'chosen');
    expect(asked('prepare-agent-learn')).toHaveLength(1);
    await pressLabel(screen, 'Asked to: Claude Code');
    await go(screen, 'Codex');
    expect(asked('cancel-agent-learn')).toEqual([['job1']]);
    expect(asked('prepare-agent-learn').at(-1)).toEqual([{ kind: 'tidy', profileId: 'a1', cli: 'codex' }]);
    expect(textsOf(screen)).toContain('With Work. The text goes to OpenAI.');
    expect(againstComputer().refused).toEqual([]);
  });

  it('forgets the question on Back and when the page is left', async () => {
    const screen = await show(<LearnScreen mode="tidy" profileId="a1" />);
    await go(screen, 'Continue');
    await go(screen, 'Back');
    expect(asked('cancel-agent-learn')).toEqual([['job1']]);
    await go(screen, 'Continue');
    await unmountAll();
    expect(asked('cancel-agent-learn')).toHaveLength(2);
  });

  it('forgets a question whose text came after the page was left, and drops a late answer', async () => {
    const prepared = held<unknown>();
    desktop.answers['prepare-agent-learn'] = prepared.answer;
    const screen = await show(<LearnScreen mode="tidy" profileId="a1" />);
    await go(screen, 'Continue');
    expect(textsOf(screen)).toContain('Reading what would be sent…');
    await unmountAll();
    await prepared.give(preview({ jobId: 'late' }));
    expect(asked('cancel-agent-learn')).toEqual([['late']]);
    expect(asked('send-agent-learn')).toEqual([]);
  });

  it('sends one tap once, and says a refusal at the start again', async () => {
    const answer = held<unknown>();
    desktop.answers['send-agent-learn'] = answer.answer;
    const screen = await show(<LearnScreen mode="describe" />);
    await type(screen, 'What should the agent do?', 'Read the changes');
    await go(screen, 'Continue');
    await pressText(screen, 'Send');
    await pressText(screen, 'Send');
    await settle();
    expect(asked('send-agent-learn')).toHaveLength(1);
    expect(textsOf(screen)).toContain('Waiting for the answer…');
    await answer.refuse('No answer in time.');
    expect(textsOf(screen)).toContain('No answer in time.');
    expect(field(screen, 'What should the agent do?')!.props.value).toBe('Read the changes');
  });

  it('stops the question when the page is left while the answer is waited for', async () => {
    const answer = held<unknown>();
    desktop.answers['send-agent-learn'] = answer.answer;
    const screen = await show(<LearnScreen mode="tidy" profileId="a1" />);
    await ask(screen);
    await unmountAll();
    expect(asked('cancel-agent-learn')).toEqual([['job1']]);
    await answer.give({ kind: 'tidy', profileId: 'a1', changes: [] });
    expect(mockRouter.replace).not.toHaveBeenCalled();
  });

  it('says a refusal to prepare, keeping what was picked', async () => {
    desktop.answers['prepare-agent-learn'] = () => ({ error: 'No CLI is on.' });
    const screen = await show(<LearnScreen mode="describe" />);
    expect(isOff(screen, 'Continue')).toBe(true);
    await type(screen, 'What should the agent do?', 'Read the changes');
    await go(screen, 'Continue');
    expect(textsOf(screen)).toContain('No CLI is on.');
    expect(field(screen, 'What should the agent do?')!.props.value).toBe('Read the changes');
  });
});

describe('a session', () => {
  it('asks of the session picked for the agent picked, shells left out', async () => {
    const screen = await show(<LearnScreen mode="session" />);
    await pressLabel(screen, 'Session: Basket');
    expect(textsOf(screen)).toContain('Other talk');
    expect(textsOf(screen)).not.toContain('sh');
    await go(screen, 'Other talk');
    await ask(screen);
    expect(asked('prepare-agent-learn')).toEqual([[{ kind: 'session', sessionId: 's3', profileId: 'a1' }]]);
    expect(textsOf(screen)).toContain('Nothing new to keep was found.');
    expect(againstComputer().refused).toEqual([]);
  });

  it('lets go of a session that the agent picked next does not offer first', async () => {
    const screen = await show(<LearnScreen mode="session" />);
    await pressLabel(screen, 'For the agent: Reviewer');
    expect(textsOf(screen)).not.toContain('Paused');
    await go(screen, 'Night triage');
    expect(textsOf(screen)).toContain('New session');
    await go(screen, 'Continue');
    expect(asked('prepare-agent-learn')[0][0]).toMatchObject({ profileId: 'a2', sessionId: 's2' });
  });

  it('shows the proposals and takes to where they wait, in the place of this page', async () => {
    result = {
      kind: 'proposals',
      profileId: 'a1',
      skipped: 2,
      items: [
        { type: 'memory', title: 'Use pnpm', quote: 'pnpm i' },
        { type: 'skill', title: 'deploy', quote: 'ship it' },
      ],
    };
    const screen = await show(<LearnScreen mode="session" sessionId="s1" profileId="a1" />);
    await ask(screen);
    expect(textsOf(screen)).toEqual(expect.arrayContaining(['Use pnpm', 'Skill: deploy', '“ship it”', '2 left out: known already, or with no passage of the text behind it.', 'Close']));
    await go(screen, 'Review in Skills');
    expect(mockRouter.replace).toHaveBeenCalledWith({ pathname: '/agents/[id]', params: { id: 'a1', tab: 'skills' } });
  });

  it('corrects a drafted skill, asks before it is left, and goes back once it is saved', async () => {
    result = { kind: 'skill', profileId: 'a1', draft: { name: 'deploy', description: 'Ship', body: 'Steps' }, warnings: ['It runs a command.'] };
    const screen = await show(<LearnScreen mode="skill" sessionId="s1" profileId="a1" />);
    await ask(screen);
    expect(asked('prepare-agent-learn')[0][0]).toMatchObject({ kind: 'skill' });
    expect(textsOf(screen)).toContain('It runs a command.');
    // Its own Cancel, and no second one.
    expect(textsOf(screen).filter((text) => text === 'Cancel' || text === 'Close')).toEqual(['Cancel']);
    expect(mockGuard.isOn).toBe(false);
    await type(screen, 'Skill text', 'Better steps');
    expect(mockGuard.isOn).toBe(true);
    const repeat = jest.fn();
    mockGuard.leave({ repeat });
    const buttons = jest.mocked(Alert.alert).mock.calls[0][2]!;
    expect(repeat).not.toHaveBeenCalled();
    buttons.find((button) => button.text === 'Discard')!.onPress!();
    expect(repeat).toHaveBeenCalled();
    desktop.answers['save-agent-skill'] = () => ({ error: 'That name is taken.' });
    await go(screen, 'Save');
    expect(textsOf(screen)).toContain('That name is taken.');
    expect(field(screen, 'Skill text')!.props.value).toBe('Better steps');
    expect(mockRouter.back).not.toHaveBeenCalled();
    desktop.answers['save-agent-skill'] = () => ({ ok: true });
    await go(screen, 'Save');
    expect(asked('save-agent-skill').at(-1)).toEqual(['a1', { name: 'deploy', description: 'Ship', body: 'Better steps' }]);
    expect(mockRouter.back).toHaveBeenCalledTimes(1);
    expect(mockRouter.replace).not.toHaveBeenCalled();
    expect(againstComputer().refused).toEqual([]);
  });

  it('asks nothing when a drafted skill is as it was again, and leaves on its Cancel', async () => {
    result = { kind: 'skill', profileId: 'a1', draft: { name: 'deploy', description: 'Ship', body: 'Steps' }, warnings: [] };
    const screen = await show(<LearnScreen mode="skill" sessionId="s1" profileId="a1" />);
    await ask(screen);
    await type(screen, 'Name', 'Bad Name');
    expect(isOff(screen, 'Save')).toBe(true);
    await type(screen, 'Name', 'deploy');
    expect(mockGuard.isOn).toBe(false);
    await go(screen, 'Cancel');
    expect(mockRouter.back).toHaveBeenCalled();
  });

  it('says to make an agent first when none is active', async () => {
    desktop.answers['get-agent-profiles'] = () => [{ id: 'a0', name: 'Paused', status: 'paused' }];
    const screen = await show(<LearnScreen mode="session" />);
    expect(textsOf(screen)).toEqual(['Create an agent in the Agents tab first.', 'Cancel']);
  });
});

describe('a new agent', () => {
  it('from a description: questions, answers, a draft to correct, then created', async () => {
    putHandoff('learn', { description: 'Read the changes' });
    result = { kind: 'questions', questions: ['Which project?', 'How strict?'] };
    const screen = await show(<LearnScreen mode="describe" />);
    await ask(screen);
    expect(asked('prepare-agent-learn')[0][0]).toEqual({ kind: 'questions', description: 'Read the changes' });
    await type(screen, 'Which project?', 'Fernwood Shop');
    expect(mockGuard.isOn).toBe(true);
    result = { kind: 'draft', name: 'Checker', role: 'Checks', instructions: 'Check.' };
    await go(screen, 'Continue');
    expect(asked('prepare-agent-learn')[1][0]).toEqual({
      kind: 'draft',
      description: 'Read the changes',
      answers: [
        { question: 'Which project?', answer: 'Fernwood Shop' },
        { question: 'How strict?', answer: '' },
      ],
    });
    await go(screen, 'Send');
    // The next answer starts untouched.
    expect(mockGuard.isOn).toBe(false);
    await type(screen, 'Name', '  ');
    expect(isOff(screen, 'Create the agent')).toBe(true);
    await type(screen, 'Name', 'Checker 2');
    await type(screen, 'Role', 'Checks all');
    await type(screen, 'Instructions', 'Check well.');
    await go(screen, 'Create the agent');
    expect(asked('create-agent-profile')).toEqual([[{ name: 'Checker 2', role: 'Checks all', instructions: 'Check well.' }]]);
    expect(mockRouter.replace).toHaveBeenCalledWith({ pathname: '/agents/[id]', params: { id: 'a9', tab: 'settings' } });
    expect(mockGuard.isOn).toBe(false);
    expect(againstComputer().refused).toEqual([]);
  });

  it('keeps the draft when the computer does not take it', async () => {
    result = { kind: 'draft', name: 'Checker', role: '', instructions: 'Check.' };
    desktop.answers['create-agent-profile'] = () => ({ error: 'That name is taken.' });
    const screen = await show(<LearnScreen mode="describe" />);
    await type(screen, 'What should the agent do?', 'x');
    await ask(screen);
    await type(screen, 'Name', 'Mine');
    await go(screen, 'Create the agent');
    expect(textsOf(screen)).toContain('That name is taken.');
    expect(field(screen, 'Name')!.props.value).toBe('Mine');
    expect(mockRouter.replace).not.toHaveBeenCalled();
  });

  it('from a project: only what was ticked goes with it, once', async () => {
    result = {
      kind: 'project',
      name: 'Keeper',
      role: 'Keeps',
      instructions: 'Keep.',
      commands: [
        { command: 'npm test', purpose: 'tests', source: 'package.json' },
        { command: 'make', purpose: 'build', source: 'Makefile' },
      ],
      memories: [{ text: 'Use pnpm', kind: 'fact', source: 'README' }],
    };
    const applied = held<unknown>();
    const screen = await show(<LearnScreen mode="project" />);
    await pressLabel(screen, 'Project: Fernwood Shop');
    expect(textsOf(screen)).not.toContain('Attic');
    await go(screen, 'Tidewater API');
    await ask(screen);
    expect(asked('prepare-agent-learn')[0][0]).toEqual({ kind: 'project', projectId: 'z' });
    await pressLabel(screen, 'make — build');
    await pressLabel(screen, 'npm test — tests');
    await pressLabel(screen, 'npm test — tests');
    await pressLabel(screen, 'Use pnpm');
    await type(screen, 'Name', 'Keeper 2');
    desktop.answers['apply-agent-learn'] = applied.answer;
    await pressText(screen, 'Create the agent');
    await pressText(screen, 'Create the agent');
    await settle();
    expect(asked('apply-agent-learn')).toEqual([['job1', { kind: 'create', name: 'Keeper 2', role: 'Keeps', commands: [1], memories: [0] }]]);
    await applied.give({ ok: true, profileId: 'a9' });
    expect(mockRouter.replace).toHaveBeenCalledWith({ pathname: '/agents/[id]', params: { id: 'a9', tab: 'overview' } });
    expect(againstComputer().refused).toEqual([]);
  });
});

describe('a tidier memory', () => {
  const change = (text: string) => ({ type: text ? 'merge' : 'remove', reason: 'Twice.', before: [{ id: 'm1', text: 'Old one' }], text });

  it('accepts one change at a time, by its place, and stays on one the computer refuses', async () => {
    result = { kind: 'tidy', profileId: 'a1', changes: [change('New one'), change(''), change('Third')] };
    const screen = await show(<LearnScreen mode="tidy" profileId="a1" />);
    await ask(screen);
    expect(textsOf(screen)).toEqual(expect.arrayContaining(['Change 1 of 3: merge. Twice.', 'Old one', 'New one']));
    await go(screen, 'Accept');
    expect(textsOf(screen)).toContain('Change 2 of 3: remove. Twice.');
    await go(screen, 'Skip');
    desktop.answers['apply-agent-learn'] = () => ({ error: 'The memory changed.' });
    await go(screen, 'Accept');
    expect(textsOf(screen)).toEqual(expect.arrayContaining(['Change 3 of 3: merge. Twice.', 'The memory changed.']));
    expect(asked('apply-agent-learn')).toEqual([
      ['job1', { kind: 'change', index: 0 }],
      ['job1', { kind: 'change', index: 2 }],
    ]);
    await go(screen, 'Skip');
    expect(textsOf(screen)).toContain('No change is left to look at.');
  });
});

describe('the lessons of a phase', () => {
  it('names the phase, and asks of it for the agent', async () => {
    const screen = await show(<LearnScreen mode="lessons" projectId="p" phaseId="ph1" />);
    expect(textsOf(screen).join('\n')).toContain('The phase “Checkout”');
    await go(screen, 'Continue');
    expect(asked('prepare-agent-learn')).toEqual([[{ kind: 'lessons', projectId: 'p', phaseId: 'ph1', profileId: 'a1' }]]);
    expect(againstComputer().refused).toEqual([]);
  });

  it('takes the title from the screen before without reading the plan', async () => {
    putHandoff('learn', { phaseTitle: 'Payments' });
    const screen = await show(<LearnScreen mode="lessons" projectId="p" phaseId="ph1" />);
    expect(textsOf(screen).join('\n')).toContain('The phase “Payments”');
    expect(asked('get-project-plan')).toEqual([]);
  });

  it('cannot go on with no phase', async () => {
    expect(isOff(await show(<LearnScreen mode="lessons" />), 'Continue')).toBe(true);
  });
});

describe('a computer that is away or older', () => {
  it('is asked for nothing, and the page says to update it', async () => {
    desktop.methods.clear();
    const screen = await show(<LearnScreen mode="describe" />);
    expect(textsOf(screen)).toEqual(['Update Axiboard on the computer to do this from here.']);
    expect(request).not.toHaveBeenCalled();
  });

  it('cannot prepare or send while offline, and keeps what was typed', async () => {
    const screen = await show(<LearnScreen mode="describe" />);
    await type(screen, 'What should the agent do?', 'x');
    await go(screen, 'Continue');
    desktop.state.status = { state: 'offline' };
    await act(async () => screen.again(<LearnScreen mode="describe" />));
    expect(isOff(screen, 'Send')).toBe(true);
    await go(screen, 'Back');
    expect(isOff(screen, 'Continue')).toBe(true);
    expect(field(screen, 'What should the agent do?')!.props.value).toBe('x');
  });
});

describe('the address of the page', () => {
  it('opens a mode it knows, and nothing else', async () => {
    mockParams = { mode: 'nothing' };
    expect(textsOf(await show(<LearnRoute />))).toContain('This cannot be opened.');
    mockParams = { mode: 'tidy', profileId: 'a1' };
    const screen = await show(<LearnRoute />);
    await go(screen, 'Continue');
    expect(asked('prepare-agent-learn')).toEqual([[{ kind: 'tidy', profileId: 'a1' }]]);
  });
});
