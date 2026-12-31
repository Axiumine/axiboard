// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';

import { textsOf } from '@/activity/testing/press';
import { asked, desktop, newDesktop, show, unmountAll } from '@/agents/testing/desktop';
import { alerts, labelled, newerDesktop, shows, tap, type, valueOf } from '@/agents/testing/knowledge-actions';
import { scheduleAgentName, scheduleAgentNote } from '@/agents/schedules';
import ScheduleScreen from '@/app/schedule';
import { ScheduleAgentButton } from '@/components/agents/actions/ScheduleAgentButton';

// The agent of a scheduled task in its form, and "Schedule" on an agent's page.

let mockParams: Record<string, string> = {};
const mockPush = jest.fn();
const mockBack = jest.fn();
const mockAct = jest.fn(async (..._args: unknown[]) => {});
let mockSchedules: object[] = [];
let mockPlace: Record<string, unknown> | null = null;
jest.mock('expo-router', () => ({
  router: { push: (to: unknown) => mockPush(to), back: () => mockBack() },
  Stack: { Screen: ({ options }: { options: { headerRight?: () => React.ReactElement } }) => options.headerRight?.() ?? null },
  useLocalSearchParams: () => mockParams,
}));
jest.mock('react-native-keyboard-controller', () => jest.requireActual('react-native-keyboard-controller/jest'));
jest.mock('@expo/vector-icons/Ionicons', () => ({ __esModule: true, default: () => null }));
jest.mock('@/store/connection', () => jest.requireActual<typeof import('@/agents/testing/desktop')>('@/agents/testing/desktop').connection);
jest.mock('@/components/Sheet', () => jest.requireActual<typeof import('@/agents/testing/knowledge-actions')>('@/agents/testing/knowledge-actions').sheet);
jest.mock('@/components/composer/ScreenKeyboardSpacer', () => ({ ScreenKeyboardSpacer: () => null }));
jest.mock('@/projects/queries', () => ({ useProject: () => ({ project: { name: 'Fernwood Shop', schedules: mockSchedules, tracks: [] } }), act: (...args: unknown[]) => mockAct(...args) }));
jest.mock('@/components/schedules/ConditionFields', () => ({ ConditionFields: () => null, useCondition: () => ({ put: () => {}, forSave: () => null }) }));
jest.mock('@/components/schedules/SessionSettings', () => ({
  SessionSettings: ({ place }: { place: Record<string, unknown> }) => {
    mockPlace = place;
    return null;
  },
}));

const task = (over: object = {}) => ({ id: 'k', name: 'Nightly', prompt: 'Check', every: 'day', enabled: true, atHour: 3, atMinute: 0, ...over });
const fieldsSent = (): Record<string, any> => {
  const [method, params] = mockAct.mock.calls.at(-1) as [string, any[]];
  return method === 'update-schedule' ? params[1] : params[0];
};

beforeEach(() => {
  newDesktop();
  newerDesktop();
  desktop.methods.add('create-schedule');
  mockParams = { projectId: 'p' };
  mockSchedules = [];
  mockPlace = null;
  mockPush.mockClear();
  mockBack.mockClear();
  mockAct.mockClear();
  Object.assign(desktop.answers, {
    'get-harnesses': () => [],
    'get-project-tree': () => ({ projects: [{ id: 'p', name: 'Fernwood Shop', root: '/demo/shop' }] }),
    'get-agent-actions': () => [
      { id: 'x', name: 'Changelog', prompt: 'Write {{project}} on {{branch}}', opens: 'session' },
      { id: 'y', name: 'Explain', prompt: 'Explain {{selection}}', opens: 'session' },
    ],
  });
});
afterEach(async () => {
  await unmountAll();
  jest.restoreAllMocks();
});

const form = () => show(<ScheduleScreen />);

describe("a new task asked from an agent's page", () => {
  beforeEach(() => {
    mockParams = { projectId: 'p', agent: 'a1' };
  });

  it('is named after the agent, takes its CLI and is saved with it', async () => {
    const screen = await form();
    expect(valueOf(screen, 'Nightly check')).toBe('Reviewer');
    expect(shows(screen, 'From the agent')).toBe(true);
    expect(mockPlace).toEqual({ projectId: 'p', trackId: null, cli: null, agentProfileId: 'a1' });
    await tap(screen, 'Changelog');
    expect(shows(screen, 'Explain')).toBe(false);
    expect(valueOf(screen, 'What the session should do')).toBe('Write Fernwood Shop on the current branch');
    await tap(screen, 'Save');
    expect(mockAct).toHaveBeenCalledTimes(1);
    expect(mockAct.mock.calls[0][0]).toBe('create-schedule');
    expect(fieldsSent()).toMatchObject({ projectId: 'p', agentProfileId: 'a1', name: 'Reviewer', prompt: 'Write Fernwood Shop on the current branch' });
    expect(mockBack).toHaveBeenCalled();
  });

  it('keeps the name typed, and drops the agent on None', async () => {
    const screen = await form();
    await type(screen, 'Nightly check', 'Mine');
    await tap(screen, 'Night triage');
    expect(valueOf(screen, 'Nightly check')).toBe('Mine');
    await tap(screen, 'None');
    expect(shows(screen, 'Default')).toBe(true);
    expect(mockPlace).not.toHaveProperty('agentProfileId');
    await type(screen, 'What the session should do', 'Do it');
    await tap(screen, 'Save');
    expect(fieldsSent()).toMatchObject({ name: 'Mine', agentProfileId: null });
  });

  it('keeps what was written when the computer refuses it', async () => {
    const said = alerts();
    mockAct.mockRejectedValueOnce(new Error('No such agent'));
    const screen = await form();
    await type(screen, 'What the session should do', 'Do it');
    await tap(screen, 'Save');
    expect(said.last()).toMatchObject({ title: 'Could not save the schedule', message: 'No such agent' });
    expect(valueOf(screen, 'What the session should do')).toBe('Do it');
    expect(mockBack).not.toHaveBeenCalled();
  });

  it('takes no agent from an address that is not an id', async () => {
    mockParams = { projectId: 'p', agent: 'not an id!' };
    const screen = await form();
    expect(mockPlace).not.toHaveProperty('agentProfileId');
    expect(valueOf(screen, 'Nightly check')).toBe('');
  });

  it('says "this project" for a task of a folder', async () => {
    mockParams = { cwd: '/demo/lantern-infra', agent: 'a1' };
    const screen = await form();
    await tap(screen, 'Changelog');
    expect(valueOf(screen, 'What the session should do')).toBe('Write this project on the current branch');
  });
});

describe('a task that is changed', () => {
  beforeEach(() => {
    mockParams = { projectId: 'p', id: 'k' };
  });

  it('keeps an agent that is not offered any more, with what the computer says of it', async () => {
    mockSchedules = [task({ agentProfileId: 'gone', agentName: 'Old reviewer', agentNote: 'wider' })];
    const screen = await form();
    expect(shows(screen, 'Old reviewer')).toBe(true);
    expect(textsOf(screen).join(' ')).toContain('It keeps what you approved until you save it again.');
    await tap(screen, 'Save');
    expect(fieldsSent()).toMatchObject({ agentProfileId: 'gone', name: 'Nightly' });
  });

  it('names a removed agent, and leaves its note once another is picked', async () => {
    mockSchedules = [task({ agentProfileId: 'gone', agentNote: 'session' })];
    const screen = await form();
    expect(shows(screen, 'Deleted agent')).toBe(true);
    await tap(screen, 'Reviewer');
    expect(textsOf(screen).join(' ')).not.toContain('A session wrote this prompt');
    expect(textsOf(screen).join(' ')).toContain('Saving approves the permissions it has today.');
  });

  it('shows the agent and keeps it on an older computer', async () => {
    desktop.methods.delete('create-agent-profile');
    mockSchedules = [task({ agentProfileId: 'a1', agentName: 'Reviewer' })];
    const screen = await form();
    expect(shows(screen, 'Runs with agent Reviewer. The agent of a task is chosen on the computer.')).toBe(true);
    expect(shows(screen, 'None')).toBe(false);
    expect(mockPlace).toMatchObject({ agentProfileId: 'a1' });
    await tap(screen, 'Save');
    expect(fieldsSent()).not.toHaveProperty('agentProfileId');
  });

  it('says nothing of agents on an older computer for a task with none', async () => {
    desktop.methods.delete('create-agent-profile');
    mockSchedules = [task()];
    const screen = await form();
    expect(textsOf(screen)).not.toContain('Agent');
  });
});

describe('what a task says of its agent', () => {
  it('has its name, that it was removed, or nothing', () => {
    expect(scheduleAgentName(task({ agentProfileId: 'a', agentName: 'Night triage' }) as never)).toBe('agent Night triage');
    expect(scheduleAgentName(task({ agentProfileId: 'a' }) as never)).toBe('its agent was removed');
    expect(scheduleAgentName(task() as never)).toBeNull();
    expect(scheduleAgentNote(task({ agentNote: 'wider' }) as never)).toContain('may do more today');
    expect(scheduleAgentNote(task() as never)).toBeNull();
  });
});

describe('Schedule on an agent page', () => {
  const profile = (over: object = {}) => ({ id: 'a1', status: 'active', approved: true, ...over }) as never;
  const button = (over: object = {}) => show(<ScheduleAgentButton profile={profile(over)} />);
  const projects = (...list: object[]) => (desktop.answers['get-project-tree'] = () => ({ projects: list }));

  it.each(['create-schedule', 'create-agent-profile'])('is not there on a computer without %s', async (method) => {
    desktop.methods.delete(method);
    expect(textsOf(await button())).toEqual([]);
    expect(asked('get-project-tree')).toEqual([]);
  });

  it('goes to a new task with ids alone, in the only project', async () => {
    await tap(await button(), 'Schedule');
    expect(mockPush).toHaveBeenCalledWith({ pathname: '/schedule', params: { projectId: 'p', agent: 'a1' } });
  });

  it('asks which project when there are several', async () => {
    projects({ id: 'q', name: 'Tidewater API' }, { id: 'p', name: 'Fernwood Shop' }, { id: 'd', name: 'Over', status: 'done' });
    const screen = await button();
    await tap(screen, 'Schedule');
    expect(shows(screen, 'Over')).toBe(false);
    expect(mockPush).not.toHaveBeenCalled();
    await tap(screen, 'Tidewater API');
    expect(mockPush).toHaveBeenCalledWith({ pathname: '/schedule', params: { projectId: 'q', agent: 'a1' } });
    await tap(screen, 'Schedule');
    await tap(screen, 'Close sheet');
    expect(labelled(screen, 'Close sheet')).toHaveLength(0);
  });

  it('says why not: not approved, not read yet, not readable, no project', async () => {
    const said = alerts();
    await tap(await button({ approved: false }), 'Schedule');
    desktop.answers['get-project-tree'] = () => new Promise(() => {});
    await unmountAll();
    await tap(await button(), 'Schedule');
    await unmountAll();
    desktop.answers['get-project-tree'] = () => {
      throw new Error('Connection lost');
    };
    await tap(await button(), 'Schedule');
    await unmountAll();
    projects();
    await tap(await button(), 'Schedule');
    expect(said.titles()).toEqual(['Approve this agent before its first session.', 'The projects are not read yet. Try again.', 'Connection lost', 'Add a project first: a task runs in a project.']);
    expect(mockPush).not.toHaveBeenCalled();
  });
});
