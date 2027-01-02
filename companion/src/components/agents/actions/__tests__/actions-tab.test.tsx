// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { ScrollView } from 'react-native';

import { textsOf } from '@/activity/testing/press';
import { asked, desktop, newDesktop, settle, show, unmountAll } from '@/agents/testing/desktop';
import { alerts, fieldsNamed, labelled, later, press, shows, tap, type, valueOf } from '@/agents/testing/knowledge-actions';
import { ActionsTab } from '@/components/agents/actions/ActionsTab';

// The Actions tab: its list, its editor, and what is sent. The keys of Axiboard Remote are here too.

const mockDispatch = jest.fn();
let mockLeave: ((event: { data: { action: object } }) => void) | null = null;
let mockHeld = false;
let mockOnComputer = false;
jest.mock('expo-router', () => ({
  router: { push: () => {} },
  useNavigation: () => ({ dispatch: (action: unknown) => mockDispatch(action) }),
  usePreventRemove: (held: boolean, leave: typeof mockLeave) => {
    mockHeld = held;
    mockLeave = leave;
  },
}));
jest.mock('react-native-keyboard-controller', () => jest.requireActual('react-native-keyboard-controller/jest'));
jest.mock('@expo/vector-icons/Ionicons', () => ({ __esModule: true, default: () => null }));
jest.mock('@/store/connection', () => jest.requireActual<typeof import('@/agents/testing/desktop')>('@/agents/testing/desktop').connection);
jest.mock('@/components/Sheet', () => jest.requireActual<typeof import('@/agents/testing/knowledge-actions')>('@/agents/testing/knowledge-actions').sheet);
jest.mock('@/shell/words', () => ({
  get ON_COMPUTER() {
    return mockOnComputer;
  },
}));

const action = (id: string, over: object = {}) => ({ id, profileId: 'a1', name: `Action ${id}`, prompt: `Prompt ${id}`, opens: 'ask', shortcut: '', sortOrder: 0, ...over });
let actions: ReturnType<typeof action>[];
let said: ReturnType<typeof alerts>;

beforeEach(() => {
  newDesktop();
  mockDispatch.mockClear();
  mockLeave = null;
  mockHeld = false;
  mockOnComputer = false;
  actions = [action('x'), action('y', { opens: 'session', shortcut: 'Cmd+Shift+KeyY' })];
  for (const method of ['get-agent-actions', 'save-agent-action', 'remove-agent-action', 'move-agent-action']) desktop.methods.add(method);
  Object.assign(desktop.answers, { 'get-agent-actions': () => actions, 'save-agent-action': () => ({ ok: true }), 'remove-agent-action': () => ({ ok: true }), 'move-agent-action': () => ({ ok: true }) });
  said = alerts();
});
afterEach(async () => {
  await unmountAll();
  jest.restoreAllMocks();
});

const open = () => show(<ActionsTab profile={{ id: 'a1' } as never} row={undefined} reload={() => {}} />);
type Screen = Awaited<ReturnType<typeof open>>;
const saved = () => asked('save-agent-action');
/** What the field called `name` does with a key. */
const key = async (screen: Screen, name: string, event: object) => {
  const preventDefault = jest.fn();
  await act(async () => (fieldsNamed(screen, name)[0].props.onKeyPress as (e: object) => void)({ nativeEvent: event, preventDefault }));
  await settle();
  return preventDefault;
};

describe('the list of the actions', () => {
  it('shows where each opens and its shortcut, and counts them', async () => {
    const screen = await open();
    expect(shows(screen, 'Actions · 2')).toBe(true);
    expect(shows(screen, 'Ask')).toBe(true);
    expect(shows(screen, 'New session · ⇧⌘Y')).toBe(true);
    expect(asked('get-agent-actions')[0]).toEqual(['a1']);
  });

  it('says there is none, offline, or why it could not be read', async () => {
    actions = [];
    let screen = await open();
    expect(shows(screen, 'No action yet. New action makes something you ask often one click.')).toBe(true);
    await unmountAll();
    newDesktop();
    desktop.methods.add('get-agent-actions');
    desktop.state.status = { state: 'offline' };
    screen = await open();
    expect(shows(screen, 'The computer is not connected.')).toBe(true);
    expect(shows(screen, 'New action')).toBe(false);
    await unmountAll();
    desktop.state.status = { state: 'online' };
    desktop.answers['get-agent-actions'] = () => ({ error: 'This agent is gone.' });
    screen = await open();
    expect(shows(screen, 'This agent is gone.')).toBe(true);
    await tap(screen, 'Try again');
    expect(asked('get-agent-actions')).toHaveLength(2);
  });

  it('brings the form into view for an action far down the list', async () => {
    const scrollTo = (ScrollView as unknown as { prototype: { scrollTo: jest.Mock } }).prototype.scrollTo;
    const screen = await open();
    scrollTo.mockClear();
    await tap(screen, 'Edit Action y');
    expect(scrollTo).toHaveBeenCalledWith({ y: 0 });
  });

  it('moves one up or down, never past an end, once', async () => {
    const answer = later();
    desktop.answers['move-agent-action'] = () => answer.promise;
    const screen = await open();
    expect(await press(screen, 'Move Action x up')).toBe(false);
    expect(await press(screen, 'Move Action y down')).toBe(false);
    await tap(screen, 'Move Action x down');
    expect(await press(screen, 'Move Action x down')).toBe(false);
    await answer.give({ ok: true });
    expect(asked('move-agent-action')).toEqual([['x', 1]]);
    await tap(screen, 'Move Action y up');
    expect(asked('move-agent-action')[1]).toEqual(['y', 0]);
  });

  it('deletes only on the yes', async () => {
    const screen = await open();
    await tap(screen, 'Delete Action x');
    expect(said.last().title).toBe('Delete the action "Action x"?');
    await said.answer('Cancel');
    expect(asked('remove-agent-action')).toEqual([]);
    await tap(screen, 'Delete Action x');
    await said.answer('Delete');
    expect(asked('remove-agent-action')).toEqual([['x']]);
  });
});

describe('Run in the list', () => {
  it('runs the action of the row, once for two taps', async () => {
    const wait = later();
    desktop.methods.add('get-agent-profiles');
    desktop.answers['get-agent-profiles'] = () => wait.promise;
    const screen = await open();
    await tap(screen, 'Run Action x');
    await tap(screen, 'Run Action x');
    await wait.give([{ id: 'a1', name: 'Reviewer', cli: 'claude', status: 'archived', approved: true }]);
    expect(asked('get-agent-profiles')).toHaveLength(1);
    expect(said.titles()).toEqual(['This agent is archived.']);
  });
});

describe('the editor of an action', () => {
  it('saves a new one with the fields the computer takes, and nothing else', async () => {
    const screen = await open();
    await tap(screen, 'New action');
    expect(await press(screen, 'Save')).toBe(false);
    await type(screen, 'Name', '  Changelog  ');
    expect(await press(screen, 'Save')).toBe(false);
    await type(screen, 'Prompt', 'Write it');
    await tap(screen, 'New session');
    await tap(screen, 'Save');
    expect(saved()).toEqual([['a1', { name: 'Changelog', prompt: 'Write it', opens: 'session', shortcut: '' }]]);
    expect(labelled(screen, 'New action')).toHaveLength(0);
  });

  it('inserts a placeholder where the cursor is, at the end when there is none', async () => {
    const screen = await open();
    await tap(screen, 'New action');
    await type(screen, 'Prompt', 'ab');
    await tap(screen, 'Insert {{project}}, the name of the project');
    expect(valueOf(screen, 'Prompt')).toBe('ab{{project}}');
    await act(async () => (fieldsNamed(screen, 'Prompt')[0].props.onSelectionChange as (e: object) => void)({ nativeEvent: { selection: { start: 0, end: 1 } } }));
    await tap(screen, 'Insert {{branch}}, the branch the folder is on');
    expect(valueOf(screen, 'Prompt')).toBe('{{branch}}b{{project}}');
  });

  it('changes one with its id, and lets go of its shortcut', async () => {
    const screen = await open();
    await tap(screen, 'Edit Action y');
    expect(shows(screen, 'Keys are recorded in Axiboard Remote.')).toBe(true);
    await tap(screen, 'Remove the shortcut');
    expect(shows(screen, 'Not set')).toBe(true);
    await tap(screen, 'Save');
    expect(saved()).toEqual([['a1', { id: 'y', name: 'Action y', prompt: 'Prompt y', opens: 'session', shortcut: '' }]]);
  });

  it('takes a shortcut chosen from the lists, when the computer says what its keys are', async () => {
    desktop.methods.add('get-computer-shortcuts');
    desktop.answers['get-computer-shortcuts'] = () => ({ isMac: true, changes: { fork: 'Cmd+Digit1' } });
    const screen = await open();
    await tap(screen, 'Edit Action y');
    await tap(screen, 'Remove the shortcut');
    await tap(screen, 'Set the shortcut');
    await tap(screen, '⌘ Command');
    await tap(screen, 'Key: Choose a key…');
    await tap(screen, '1');
    await tap(screen, 'Use these keys');
    expect(shows(screen, '⌘1 is already the shortcut of “Fork session”.')).toBe(true);
    expect(await press(screen, 'Save')).toBe(false);
    await tap(screen, 'Change the shortcut');
    await tap(screen, '⌥ Option');
    await tap(screen, 'Use these keys');
    await tap(screen, 'Save');
    expect(saved()).toEqual([['a1', { id: 'y', name: 'Action y', prompt: 'Prompt y', opens: 'session', shortcut: 'Cmd+Alt+Digit1' }]]);
  });

  it('keeps what was written when the computer refuses it', async () => {
    desktop.answers['save-agent-action'] = () => ({ error: 'These keys are taken.' });
    const screen = await open();
    await tap(screen, 'New action');
    await type(screen, 'Name', 'n');
    await type(screen, 'Prompt', 'p');
    await tap(screen, 'Save');
    expect(shows(screen, 'These keys are taken.')).toBe(true);
    expect(valueOf(screen, 'Prompt')).toBe('p');
  });

  it('asks before what was written is dropped: Cancel, another action, or leaving the screen', async () => {
    const screen = await open();
    await tap(screen, 'New action');
    expect(mockHeld).toBe(false);
    await tap(screen, 'Edit Action x');
    expect(said.asked).toEqual([]);
    await type(screen, 'Prompt', 'mine');
    expect(mockHeld).toBe(true);
    await tap(screen, 'Edit Action y');
    await said.answer('Cancel');
    expect(valueOf(screen, 'Prompt')).toBe('mine');
    await act(async () => mockLeave!({ data: { action: { type: 'GO_BACK' } } }));
    await said.answer('Discard');
    expect(mockDispatch).toHaveBeenCalledWith({ type: 'GO_BACK' });
    await tap(screen, 'Cancel');
    await said.answer('Discard');
    expect(labelled(screen, 'Edit action')).toHaveLength(0);
    await tap(screen, 'Edit Action x');
    await type(screen, 'Prompt', 'other');
    await tap(screen, 'Edit Action y');
    await said.answer('Discard');
    expect(valueOf(screen, 'Prompt')).toBe('Prompt y');
    const before = said.asked.length;
    await tap(screen, 'Cancel');
    expect(said.asked).toHaveLength(before);
  });

  it('a save answered late does not close the editor opened since', async () => {
    const answer = later();
    desktop.answers['save-agent-action'] = () => answer.promise;
    const screen = await open();
    await tap(screen, 'Edit Action x');
    await type(screen, 'Prompt', 'first');
    await tap(screen, 'Save');
    expect(await press(screen, 'Save')).toBe(false);
    await tap(screen, 'Edit Action y');
    await said.answer('Discard');
    await type(screen, 'Prompt', 'second');
    await answer.give({ ok: true });
    expect(valueOf(screen, 'Prompt')).toBe('second');
    expect(saved()).toHaveLength(1);
  });

  it('does not save from the keys on a phone', async () => {
    const screen = await open();
    await tap(screen, 'Edit Action x');
    expect(await key(screen, 'Name', { key: 's', metaKey: true })).not.toHaveBeenCalled();
    expect(saved()).toEqual([]);
  });

  it.each([
    ['Cmd+S', { key: 's', metaKey: true }],
    ['Ctrl+Enter', { key: 'Enter', ctrlKey: true }],
  ])('saves with %s in Axiboard Remote', async (_name, event) => {
    mockOnComputer = true;
    const screen = await open();
    await tap(screen, 'Edit Action x');
    expect(await key(screen, 'Prompt', event)).toHaveBeenCalled();
    expect(saved()).toHaveLength(1);
  });

  it('cancels with Escape in Axiboard Remote, with the question, and leaves typing alone', async () => {
    mockOnComputer = true;
    const screen = await open();
    await tap(screen, 'Edit Action x');
    expect(await key(screen, 'Name', { key: 's' })).not.toHaveBeenCalled();
    await type(screen, 'Name', 'changed');
    await key(screen, 'Name', { key: 'Escape' });
    expect(said.last().title).toBe('Discard what you wrote of this action?');
    expect(textsOf(screen)).toContain('Edit action');
  });

  it('holds keys another action has, and not the ones it had already', async () => {
    actions = [action('x', { shortcut: 'Cmd+Shift+KeyX' }), action('y', { shortcut: 'Cmd+Shift+KeyX' })];
    const screen = await open();
    await tap(screen, 'Edit Action y');
    expect(shows(screen, '⇧⌘X is already the shortcut of “Action x”.')).toBe(true);
    await type(screen, 'Name', 'renamed');
    await tap(screen, 'Save');
    expect(saved()).toHaveLength(1);
  });
});
