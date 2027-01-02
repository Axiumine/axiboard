// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Set up Axiboard from a device: the same steps as at the computer, each to leave out, and nothing saved but what is chosen.
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';

import { asked, desktop, newDesktop, settle, show, unmountAll } from '@/agents/testing/desktop';
import { press, shows, tap } from '@/agents/testing/knowledge-actions';
import { textsOf } from '@/activity/testing/press';
import { FirstStepsNotice, FirstStepsRow } from '@/components/first-steps/FirstStepsNotice';
import FirstStepsScreen from '@/app/first-steps';
import { ALERT_FIELDS } from '@axiboard/shared/settings-choices';

const mockRouter = { push: jest.fn(), back: jest.fn(), replace: jest.fn() };
jest.mock('expo-router', () => ({
  get router() {
    return mockRouter;
  },
}));
jest.mock('react-native-keyboard-controller', () => jest.requireActual('react-native-keyboard-controller/jest'));
jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 0, right: 0, bottom: 0, left: 0 }) }));
jest.mock('@/components/settings/VoiceTry', () => ({ VoiceTry: () => null }));
jest.mock('@expo/vector-icons/Ionicons', () => ({ __esModule: true, default: () => null }));
jest.mock('@/store/connection', () => jest.requireActual<typeof import('@/agents/testing/desktop')>('@/agents/testing/desktop').connection);

let values: Record<string, unknown>;
let claude: object;

beforeEach(() => {
  newDesktop();
  for (const spy of Object.values(mockRouter)) spy.mockClear();
  values = { permissionMode: null, disabledHarnesses: [], ...Object.fromEntries(ALERT_FIELDS.map((field) => [field.key, field.default])) };
  claude = { id: 'claude', label: 'Claude Code', state: 'ok', version: '2.1.400', text: 'It works.' };
  for (const method of ['get-first-steps', 'get-global-settings', 'get-installation-parts', 'check-installation-part']) desktop.methods.add(method);
  Object.assign(desktop.answers, {
    'get-first-steps': () => 'all',
    'end-first-steps': () => ({ ok: true }),
    'get-global-settings': () => ({ values, options: { harnesses: [], shellProfiles: [], allFromDevices: true } }),
    'set-global-settings': ([patch]: [object]) => {
      values = { ...values, ...patch };
      return { ok: true, settings: values };
    },
    'get-installation-parts': () => ['claude', 'codex', 'gh'].map((id) => ({ id, label: id })),
    'check-installation-part': ([id]: [string]) => (id === 'claude' ? claude : { id, label: id, state: 'optional', text: `${id} is not here.` }),
  });
});
afterEach(unmountAll);

const open = () => show(<FirstStepsScreen />);
/** The step of the permissions, which is the second. */
const permissions = async () => {
  const screen = await open();
  await tap(screen, 'Continue');
  return screen;
};
const saved = () => asked('set-global-settings').map(([patch]) => patch);

describe('where they are opened from', () => {
  it('is a notice over the projects of a new install, until they are closed', async () => {
    const screen = await show(<FirstStepsNotice />);
    expect(shows(screen, 'Set up Axiboard on the computer')).toBe(true);
    await tap(screen, 'Open');
    expect(mockRouter.push).toHaveBeenCalledWith('/first-steps');
    desktop.answers['end-first-steps'] = () => Promise.reject(new Error('The connection was lost'));
    await tap(screen, 'Not now');
    expect(asked('end-first-steps')).toHaveLength(1);
    expect(textsOf(screen)).toEqual([]);
  });

  it('is nothing for an install that was set up, or that has only the dictation to see', async () => {
    for (const steps of [null, 'voice']) {
      newDesktop();
      desktop.methods.add('get-first-steps');
      desktop.answers['get-first-steps'] = () => steps;
      expect(textsOf(await show(<FirstStepsNotice />))).toEqual([]);
    }
  });

  it('is a row of the settings at any time, with a computer that has them', async () => {
    await tap(await show(<FirstStepsRow />), 'Open');
    expect(mockRouter.push).toHaveBeenCalledWith('/first-steps');
    desktop.methods.clear();
    expect(textsOf(await show(<FirstStepsRow />))).toEqual([]);
  });
});

describe('the steps', () => {
  it('begin with the agents of the computer, and no other part is checked', async () => {
    const screen = await open();
    for (const text of ['Step 1 of 4', 'Agents on this computer', 'It works.', 'codex is not here.']) expect(shows(screen, text)).toBe(true);
    expect(
      asked('check-installation-part')
        .map(([id]) => id)
        .sort(),
    ).toEqual(['claude', 'codex']);
    await tap(screen, 'Check again');
    expect(asked('check-installation-part').length).toBeGreaterThan(2);
  });

  it('say why the agents were not checked', async () => {
    desktop.answers['get-installation-parts'] = () => Promise.reject(new Error('The connection was lost'));
    expect(shows(await open(), 'The connection was lost')).toBe(true);
  });

  it('have the dictation where the computer has one', async () => {
    desktop.methods.add('get-speech');
    desktop.answers['get-speech'] = () => ({ engines: [], unavailable: null, used: null });
    values = { ...values, voiceDictationButton: true, voiceEngine: '' };
    const screen = await permissions();
    expect(shows(screen, 'Step 2 of 5')).toBe(true);
    await tap(screen, 'Continue');
    expect(shows(screen, 'Dictate in any text field')).toBe(true);
  });

  it('go on to what Axiboard calls for, and end with a project', async () => {
    const screen = await permissions();
    await tap(screen, 'Continue');
    await tap(screen, 'When a Session Finishes');
    expect(saved()).toContainEqual({ notifyFinished: false });
    await tap(screen, 'Continue');
    expect(shows(screen, 'Your first project')).toBe(true);
    expect(await press(screen, 'Close setup')).toBe(false);
    await tap(screen, 'New project…');
    expect(mockRouter.replace).toHaveBeenCalledWith('/new-project');
    expect(asked('end-first-steps')).toHaveLength(1);
  });

  it('can be gone back through, and finished without a project', async () => {
    const screen = await permissions();
    await tap(screen, 'Back');
    expect(shows(screen, 'Step 1 of 4')).toBe(true);
    for (let step = 0; step < 3; step++) await tap(screen, 'Continue');
    await tap(screen, 'Finish without a project');
    expect(mockRouter.back).toHaveBeenCalledTimes(1);
  });

  it('can be closed at any of them, which holds for the computer too', async () => {
    await tap(await open(), 'Close setup');
    expect(asked('end-first-steps')).toHaveLength(1);
    expect(mockRouter.back).toHaveBeenCalledTimes(1);
  });
});

describe('what Claude may do without asking', () => {
  it('is suggested to a new install, and saved by Continue alone', async () => {
    const screen = await permissions();
    expect(shows(screen, 'Auto (suggested)')).toBe(true);
    expect(saved()).toEqual([]);
    await tap(screen, 'Continue');
    expect(saved()).toEqual([{ permissionMode: 'auto' }]);
  });

  it('is what the user picks, with a warning for Bypass', async () => {
    const screen = await permissions();
    await tap(screen, 'Bypass');
    expect(textsOf(screen).join('\n')).toContain('Nothing checks what Claude does.');
    await tap(screen, 'Manual');
    expect(textsOf(screen).join('\n')).not.toContain('Nothing checks what Claude does.');
    await tap(screen, 'Continue');
    expect(saved()).toEqual([{ permissionMode: 'default' }]);
  });

  it('is the one there is for an install that was set up, and is not saved again', async () => {
    desktop.answers['get-first-steps'] = () => null;
    const screen = await permissions();
    expect(shows(screen, "Claude Code's own setting")).toBe(true);
    await tap(screen, 'Continue');
    expect(saved()).toEqual([]);
  });

  it('is not suggested with a Claude Code too old for it, and nothing is saved', async () => {
    claude = { ...claude, version: '2.1.300' };
    const screen = await permissions();
    expect(textsOf(screen).join('\n')).toContain('Update it before you choose Auto.');
    await tap(screen, 'Continue');
    expect(saved()).toEqual([]);
  });

  it('stays on the step when it was not saved, and says why', async () => {
    const screen = await permissions();
    for (const [problem, words] of [
      [new Error('The connection was lost'), 'The connection was lost'],
      ['gone', 'gone'],
    ] as const) {
      desktop.answers['set-global-settings'] = () => Promise.reject(problem);
      await tap(screen, 'Continue');
      await settle();
      expect(shows(screen, words)).toBe(true);
      expect(shows(screen, 'Step 2 of 4')).toBe(true);
    }
  });
});
