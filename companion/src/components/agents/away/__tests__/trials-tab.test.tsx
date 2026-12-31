// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';

import { closeCase, useOpenCase } from '@/agents/away/case-store';
import { putHandoff } from '@/agents/handoff';
import { asked, desktop, newDesktop, settle, show, unmountAll } from '@/agents/testing/desktop';
import { answerDialog, choose, dialogs, goOffline, later, press, tap, tapTwice, valueOf, watchAlerts, words, write } from '@/agents/testing/quality-away';
import { TRIAL_WORDS } from '@axiboard/shared/agents-away-trials';
import { TrialsTab } from '../TrialsTab';

jest.mock('@/store/connection', () => jest.requireActual<typeof import('@/agents/testing/quality-away')>('@/agents/testing/quality-away').connection);
jest.mock('expo-router', () => ({ router: { push: () => {} }, Stack: { Screen: () => null }, useNavigation: () => ({ setParams: () => {} }) }));
jest.mock('@expo/vector-icons/Ionicons', () => ({ __esModule: true, default: () => null }));
jest.mock('react-native-keyboard-controller', () => jest.requireActual('react-native-keyboard-controller/jest'));
jest.mock('@/layout/bottomInset', () => ({ useWindowInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }));
jest.mock('@/components/agents/words/InstructionsProposal', () => ({ InstructionsProposal: () => null }));

const agent = { id: 'a1', name: 'Reviewer', cli: 'claude', instructions: 'Read it all' };
const stored = { id: 'c1', profileId: 'a1', createdAt: '2026-01-01', name: 'Cart total', request: 'Fix the total', projectId: 'p', folder: '/demo/shop', commit: 'abcdef1234567', expectations: [{ kind: 'command', command: 'npm test', minutes: 5 }] };
const overview = (over: object = {}) => ({ cases: [stored], proposal: null, run: null, calibration: null, busyWith: null, ...over });
const plan = (over: object = {}) => ({ cli: 'claude', model: '', sessions: 2, questions: 0, judges: [], commands: ['npm test'], labels: ['before', 'after'], ...over });
let trials: ReturnType<typeof overview>;

const METHODS = ['get-agent-trials', 'save-agent-trial', 'remove-agent-trial', 'plan-agent-trials', 'start-agent-trials', 'stop-agent-trials', 'decide-agent-trials', 'plan-agent-calibration', 'start-agent-calibration', 'get-agent-trial-folders', 'get-agent-profiles'];

beforeEach(() => {
  newDesktop();
  closeCase();
  watchAlerts();
  trials = overview();
  METHODS.forEach((method) => desktop.methods.add(method));
  Object.assign(desktop.answers, {
    'get-agent-trials': () => trials,
    'get-agent-profiles': () => [{ id: 'a2', name: 'Judge', status: 'active', approved: true }],
    'get-project-tree': () => ({
      projects: [
        { id: 'p', name: 'Fernwood Shop', root: '/demo/shop' },
        { id: 'q', name: 'Tidewater API', root: '/demo/api' },
      ],
    }),
    'get-agent-trial-folders': ([id]: string[]) => [id === 'p' ? '/demo/shop' : '/demo/api'],
    'save-agent-trial': () => true,
    'remove-agent-trial': () => true,
    'plan-agent-trials': () => plan(),
    'start-agent-trials': () => true,
    'stop-agent-trials': () => true,
    'decide-agent-trials': () => true,
    'plan-agent-calibration': () => ({ model: '', questions: 10 }),
    'start-agent-calibration': () => true,
  });
});
afterEach(async () => {
  await unmountAll();
  jest.restoreAllMocks();
});

const open = () => show(<TrialsTab profile={agent as never} row={agent as never} reload={() => {}} />);
type Screen = Awaited<ReturnType<typeof open>>;
const fillNewCase = async (screen: Screen) => {
  await press(screen, 'New case');
  await write(screen, TRIAL_WORDS.name, 'Empty cart');
  await write(screen, TRIAL_WORDS.request, 'Handle an empty cart');
  await press(screen, `${TRIAL_WORDS.project}: ${TRIAL_WORDS.pickProject}`);
  await press(screen, 'Fernwood Shop');
  await write(screen, TRIAL_WORDS.command, 'npm test');
};

describe('the cases', () => {
  it('lists them, and deletes one only after the question is answered yes', async () => {
    const screen = await open();
    expect(words(screen)).toContain('from abcdef12 · 1 check');
    await press(screen, 'Delete Cart total');
    await answerDialog('Cancel');
    expect(asked('remove-agent-trial')).toEqual([]);
    await press(screen, 'Delete Cart total');
    await answerDialog('Delete');
    expect(asked('remove-agent-trial')).toEqual([['c1']]);
  });

  it('cannot delete while the computer is away', async () => {
    const screen = await open();
    goOffline();
    await screen.again(<TrialsTab profile={agent as never} row={agent as never} reload={() => {}} />);
    expect(await tap(screen, 'Delete Cart total')).toBe(false);
  });

  it('offers no new case past five', async () => {
    trials = overview({ cases: Array.from({ length: 5 }, (_, i) => ({ ...stored, id: `c${i}`, name: `Case ${i}` })) });
    expect(words(await open())).not.toContain('New case');
  });

  it('sends the case with the fields of a draft alone, once for two taps, and closes the form', async () => {
    const saved = later();
    desktop.answers['save-agent-trial'] = saved.wait;
    const screen = await open();
    await fillNewCase(screen);
    await tapTwice(screen, TRIAL_WORDS.saveCase);
    expect(asked('save-agent-trial')).toEqual([['a1', { name: 'Empty cart', request: 'Handle an empty cart', projectId: 'p', folder: '/demo/shop', commit: 'HEAD', expectations: [{ kind: 'command', command: 'npm test', minutes: 5 }] }]]);
    await saved.answer(true);
    expect(useOpenCase.getState().open).toBeNull();
  });

  it('keeps what was written when the computer refuses it, and says a bad case before sending it', async () => {
    desktop.answers['save-agent-trial'] = () => ({ error: 'No such commit' });
    const screen = await open();
    await press(screen, 'New case');
    await press(screen, TRIAL_WORDS.saveCase);
    expect(words(screen)).toContain('The name is empty.');
    expect(asked('save-agent-trial')).toEqual([]);
    await act(async () => closeCase());
    await fillNewCase(screen);
    await press(screen, TRIAL_WORDS.saveCase);
    expect(words(screen)).toContain('No such commit');
    expect(valueOf(screen, TRIAL_WORDS.name)).toBe('Empty cart');
  });

  it('does not close a case opened while the one before was being saved', async () => {
    const saved = later();
    desktop.answers['save-agent-trial'] = saved.wait;
    const screen = await open();
    await fillNewCase(screen);
    await press(screen, TRIAL_WORDS.saveCase);
    await press(screen, 'Cancel');
    await answerDialog('Discard');
    await press(screen, 'Edit Cart total');
    await saved.answer(true);
    expect(valueOf(screen, TRIAL_WORDS.name)).toBe('Cart total');
  });

  it('keeps what was written when the check kind, the project or the repository chosen is the one already there', async () => {
    const screen = await open();
    await press(screen, 'Edit Cart total');
    await press(screen, `${TRIAL_WORDS.whatIsChecked}: A command passes`);
    await press(screen, 'A command passes');
    await press(screen, `${TRIAL_WORDS.project}: Fernwood Shop`);
    await press(screen, 'Fernwood Shop');
    expect(valueOf(screen, TRIAL_WORDS.command)).toBe('npm test');
    expect(useOpenCase.getState().open?.draft.folder).toBe('/demo/shop');
    await press(screen, `${TRIAL_WORDS.project}: Fernwood Shop`);
    await press(screen, 'Tidewater API');
    expect(useOpenCase.getState().open?.draft).toMatchObject({ projectId: 'q', folder: '/demo/api' });
  });

  it('takes the repository picked among those of the project', async () => {
    desktop.answers['get-agent-trial-folders'] = () => ['/demo/shop', '/demo/shop/web'];
    const screen = await open();
    await press(screen, 'Edit Cart total');
    await choose(screen, `${TRIAL_WORDS.repository}: /demo/shop`, '/demo/shop/web');
    expect(useOpenCase.getState().open?.draft.folder).toBe('/demo/shop/web');
  });

  it('closes an untouched case at once, and asks before it drops what was written', async () => {
    const screen = await open();
    await press(screen, 'Edit Cart total');
    await press(screen, 'Cancel');
    expect(dialogs).toEqual([]);
    expect(useOpenCase.getState().open).toBeNull();
    await press(screen, 'New case');
    await write(screen, TRIAL_WORDS.name, 'Half written');
    await press(screen, 'Cancel');
    await answerDialog('Cancel');
    expect(valueOf(screen, TRIAL_WORDS.name)).toBe('Half written');
  });

  it('writes every kind of check, adds and removes lines', async () => {
    const screen = await open();
    await press(screen, 'Edit Cart total');
    await write(screen, `${TRIAL_WORDS.atMost} ${TRIAL_WORDS.minutes}`, '9');
    await press(screen, TRIAL_WORDS.addCheck);
    await write(screen, TRIAL_WORDS.text, 'total');
    await write(screen, TRIAL_WORDS.file, 'src/cart.ts');
    await press(screen, TRIAL_WORDS.addCheck);
    await press(screen, `${TRIAL_WORDS.whatIsChecked}: A text is there`);
    await press(screen, 'A reviewer agrees');
    expect(useOpenCase.getState().open?.draft.expectations.map((one) => one.kind)).toEqual(['command', 'review', 'present']);
    await write(screen, TRIAL_WORDS.criteria, 'It reads well');
    await press(screen, `${TRIAL_WORDS.judgedBy}: ${TRIAL_WORDS.ownCli}`);
    await press(screen, 'Judge');
    await press(screen, 'Remove check 3');
    await write(screen, TRIAL_WORDS.commit, 'main~2');
    await press(screen, TRIAL_WORDS.saveCase);
    expect(asked('save-agent-trial')[0][1]).toEqual({
      id: 'c1',
      name: 'Cart total',
      request: 'Fix the total',
      projectId: 'p',
      folder: '/demo/shop',
      commit: 'main~2',
      expectations: [
        { kind: 'command', command: 'npm test', minutes: 9 },
        { kind: 'review', criteria: 'It reads well', reviewerId: 'a2' },
      ],
    });
  });

  it('puts in the form a case proposed elsewhere for this agent, and no other one', async () => {
    const draft = { name: 'From review', request: '', projectId: 'p', folder: '/demo/shop', commit: 'HEAD', expectations: [] };
    putHandoff('trialDraft', { profileId: 'other', draft });
    const screen = await open();
    expect(useOpenCase.getState().open).toBeNull();
    await act(async () => putHandoff('trialDraft', { profileId: 'a1', draft }));
    await settle();
    expect(valueOf(screen, TRIAL_WORDS.name)).toBe('From review');
  });

  it('shows no trials on a computer that has none, and says it is away when it is', async () => {
    desktop.methods.delete('get-agent-trials');
    expect(words(await open())).toContain('This computer cannot show the trials from here.');
    await unmountAll();
    goOffline();
    const screen = await open();
    expect(words(screen)).toContain('The computer is not connected.');
    expect(await tap(screen, 'Run…')).toBe(false);
  });

  it('says why the computer could not read them', async () => {
    desktop.answers['get-agent-trials'] = () => ({ error: 'The database is busy' });
    expect(words(await open())).toContain('The database is busy');
  });
});

describe('a run', () => {
  it('starts only after OK on the question that shows the commands', async () => {
    const screen = await open();
    await press(screen, 'Run…');
    expect(dialogs[0]).toMatchObject({ title: 'Run the trials?', message: expect.stringContaining('npm test') });
    expect(asked('start-agent-trials')).toEqual([]);
    await answerDialog('OK');
    expect(asked('plan-agent-trials')).toEqual([['a1'], ['a1']]);
    expect(asked('start-agent-trials')).toEqual([['a1']]);
  });

  it('starts nothing on Cancel', async () => {
    const screen = await open();
    await press(screen, 'Run…');
    await answerDialog('Cancel');
    expect(asked('start-agent-trials')).toEqual([]);
  });

  it('asks again, and starts nothing, when a case changed while the question was open', async () => {
    const screen = await open();
    await press(screen, 'Run…');
    desktop.answers['plan-agent-trials'] = () => plan({ commands: ['rm -rf build'] });
    await answerDialog('OK');
    expect(asked('start-agent-trials')).toEqual([]);
    expect(dialogs).toHaveLength(2);
    expect(dialogs[1].message).toContain('rm -rf build');
    await answerDialog('OK');
    expect(asked('start-agent-trials')).toEqual([['a1']]);
  });

  it('starts nothing when the plan cannot be made, before or after the question', async () => {
    const screen = await open();
    desktop.answers['plan-agent-trials'] = () => ({ error: 'No case' });
    await press(screen, 'Run…');
    expect(dialogs.map((one) => one.message)).toEqual(['No case']);
    desktop.answers['plan-agent-trials'] = () => plan();
    await press(screen, 'Run…');
    desktop.answers['plan-agent-trials'] = () => ({ error: 'Gone' });
    await answerDialog('OK');
    expect(asked('start-agent-trials')).toEqual([]);
  });

  it('cannot run with no case or while another agent runs, and can be stopped while it runs', async () => {
    trials = overview({ cases: [] });
    expect(await tap(await open(), 'Run…')).toBe(false);
    await unmountAll();
    trials = overview({ busyWith: 'other', proposal: { instructions: 'x', at: 'y' } });
    const other = await open();
    expect(words(other)).toContain(TRIAL_WORDS.othersRun);
    expect(words(other)).toContain(TRIAL_WORDS.againstProposal);
    expect(await tap(other, 'Run…')).toBe(false);
    await unmountAll();
    trials = overview({ busyWith: 'a1' });
    await press(await open(), 'Stop');
    expect(asked('stop-agent-trials')).toEqual([[]]);
  });

  const results = (version: string, pass: boolean) => ({ caseId: 'c1', caseName: 'Cart total', version, pass, checks: [{ text: 'npm test', pass, detail: `${version} output` }] });
  const run = (over: object = {}) => ({ state: 'done', labels: ['before', 'after'], cases: 1, done: 2, total: 2, error: '', decided: '', results: [results('before', false), results('after', true)], ...over });

  it('shows the result with its checks, and sends the yes or the no', async () => {
    trials = overview({ run: run() });
    const screen = await open();
    expect(words(screen)).toContain('from 0/1 to 1/1');
    await press(screen, 'before: failed');
    expect(words(screen)).toContain('after output');
    await press(screen, 'Adopt after');
    await press(screen, 'Discard it, keep before');
    expect(asked('decide-agent-trials')).toEqual([
      ['a1', true],
      ['a1', false],
    ]);
  });

  it.each([
    [{ state: 'running', done: 1 }, '1 of 2 sessions'],
    [{ state: 'failed', error: 'It broke' }, 'It broke'],
    [{ decided: 'adopted' }, 'Adopted.'],
    [{ decided: 'discarded' }, 'Discarded.'],
  ])('offers no decision on %j', async (over, text) => {
    trials = overview({ run: run(over) });
    const screen = await open();
    expect(words(screen)).toContain(text);
    expect(words(screen)).not.toContain('Adopt after');
  });
});

describe('a calibration', () => {
  const pickPlace = async (screen: Screen) => {
    await press(screen, `${TRIAL_WORDS.project}: ${TRIAL_WORDS.pickProject}`);
    await press(screen, 'Fernwood Shop');
  };

  it('waits for a repository, then asks, and sends the agent, the project and the folder', async () => {
    const screen = await open();
    expect(await tap(screen, 'Calibrate…')).toBe(false);
    await pickPlace(screen);
    await press(screen, 'Calibrate…');
    expect(dialogs[0].title).toBe('Calibrate “Reviewer”?');
    expect(asked('start-agent-calibration')).toEqual([]);
    await answerDialog('OK');
    expect(asked('start-agent-calibration')).toEqual([['a1', 'p', '/demo/shop']]);
  });

  it('asks again when what it would ask changed, and starts nothing on a refusal', async () => {
    const screen = await open();
    await pickPlace(screen);
    await press(screen, 'Calibrate…');
    desktop.answers['plan-agent-calibration'] = () => ({ model: '', questions: 12 });
    await answerDialog('OK');
    expect(asked('start-agent-calibration')).toEqual([]);
    expect(dialogs[1].message).toContain('12 questions');
    desktop.answers['plan-agent-calibration'] = () => ({ error: 'Not a repository' });
    await press(screen, 'Calibrate…');
    expect(asked('start-agent-calibration')).toEqual([]);
  });

  const row = (over: object) => ({ commit: 'abc', subject: 'Add cart', planted: null, verdict: 'pass', found: false, note: '', ...over });

  it('shows what it found, and each diff when opened', async () => {
    trials = overview({ calibration: { state: 'done', error: '', done: 2, total: 2, rows: [row({ planted: { file: 'cart.ts', line: 3, what: 'off by one' }, found: true }), row({ verdict: 'cannot check', note: 'Too long' })] } });
    const screen = await open();
    expect(words(screen)).toContain('Found 1 of 1 planted errors');
    expect(words(screen)).toContain('1 answers could not be read.');
    await press(screen, ' Add cart · off by one: found');
    expect(words(screen)).toContain('Planted in cart.ts:3');
    expect(words(screen)).toContain(TRIAL_WORDS.noFinding);
  });

  it('says a calibration that did not finish, and stops one that runs', async () => {
    trials = overview({ calibration: { state: 'failed', error: 'Out of quota', done: 1, total: 2, rows: [] } });
    const screen = await open();
    expect(words(screen)).toContain('The calibration did not finish.');
    expect(words(screen)).toContain('Out of quota');
    await unmountAll();
    trials = overview({ busyWith: 'a1', calibration: { state: 'running', error: '', done: 1, total: 2, rows: [] } });
    const running = await open();
    expect(words(running)).toContain('Running · 1 of 2 questions');
    await press(running, 'Stop');
    expect(asked('stop-agent-trials')).toEqual([[]]);
  });
});
