// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';

import { asked, desktop, newDesktop, settle, show, unmountAll } from '@/agents/testing/desktop';
import { alerts, later, newerDesktop, press, shows, tap, type, valueOf } from '@/agents/testing/knowledge-actions';
import { ContinueDialog } from '@/components/session-extras/ContinueDialog';

// "Continue in…" with the agent of the old session: kept, changed or let go, and seen before it starts.

const mockPush = jest.fn();
let mockForm: { runtime: string; values: Record<string, unknown>; onChange: (next: object) => void; without?: readonly string[] } | null = null;
jest.mock('@/store/connection', () => jest.requireActual<typeof import('@/agents/testing/desktop')>('@/agents/testing/desktop').connection);
jest.mock('@/components/Sheet', () => jest.requireActual<typeof import('@/agents/testing/knowledge-actions')>('@/agents/testing/knowledge-actions').sheet);
jest.mock('expo-router', () => ({ router: { push: (to: unknown) => mockPush(to) } }));
jest.mock('@expo/vector-icons/Ionicons', () => ({ __esModule: true, default: () => null }));
jest.mock('@/sessions/refresh', () => ({ refreshSessionLists: () => {} }));
jest.mock('@/components/OptionsForm', () => ({
  OptionsForm: (props: typeof mockForm) => {
    mockForm = props;
    return null;
  },
}));

const plan = (over: object = {}) => ({ title: 'Old talk', cli: 'claude', instructions: 'Go on', head: 'Read it first.', projectPath: '/demo/shop', projectId: 'p', agentProfileId: 'a1', running: false, ...over });
const sent = () => asked('continue-session').map((params) => params as [string, Record<string, any>]);
let said: ReturnType<typeof alerts>;

beforeEach(() => {
  newDesktop();
  newerDesktop();
  mockForm = null;
  mockPush.mockClear();
  Object.assign(desktop.answers, {
    'plan-continuation': () => plan(),
    'get-harnesses': () => [
      { id: 'claude', label: 'Claude Code', enabled: true },
      { id: 'codex', label: 'Codex', enabled: true },
    ],
    'get-effective-settings': () => ({ worktree: true, permissionMode: 'acceptEdits' }),
    'get-project-tree': () => ({ projects: [{ id: 'p', name: 'Fernwood Shop', root: '/demo/shop', tracks: [] }] }),
    'continue-session': () => ({ sessionId: 's9' }),
  });
  said = alerts();
});
afterEach(async () => {
  await unmountAll();
  jest.restoreAllMocks();
});

const onClose = jest.fn();
const open = () => show(<ContinueDialog sessionId="s1" onClose={onClose} />);

describe('Continue in… on a computer that makes agents', () => {
  it('keeps the old session\'s agent, taken from the plan, and sends all that "Runs with" shows', async () => {
    const screen = await open();
    expect(shows(screen, 'Runs with')).toBe(true);
    expect(mockForm!.without).toEqual(['worktree', 'worktreeName']);
    expect(mockForm!.values).toMatchObject({ model: 'opus', permissionMode: 'plan' });
    await tap(screen, 'Start');
    expect(asked('check-agent-start')).toEqual([[{ profileId: 'a1', projectId: 'p', projectPath: '/demo/shop', cli: 'claude', claudeConfigDir: '/demo/claude-agent' }]]);
    expect(sent()).toEqual([['s1', { runtime: 'claude', instructions: 'Go on', options: { ...mockForm!.values, agentProfileId: 'a1' } }]]);
    // The session is not looked for in the list of the sessions: an archived one keeps its agent.
    expect(asked('get-projects')).toEqual([]);
    expect(mockPush).toHaveBeenCalledWith({ pathname: '/session/[id]', params: { id: 's9', tab: 'terminal' } });
  });

  it('names what was changed by hand, never a worktree', async () => {
    const screen = await open();
    await act(async () => mockForm!.onChange({ ...mockForm!.values, model: 'sonnet', worktree: false }));
    await settle();
    await tap(screen, 'Start');
    expect(sent()[0][1].options.agentOverrides).toEqual({ model: 'sonnet' });
  });

  it('says outright that no agent goes on when None is picked', async () => {
    const screen = await open();
    await tap(screen, 'None');
    expect(shows(screen, 'Runs with')).toBe(false);
    await tap(screen, 'Start');
    expect(asked('check-agent-start')).toEqual([]);
    expect(sent()[0][1].options).toEqual({ permissionMode: 'acceptEdits', agentProfileId: '' });
  });

  it('sends no agent field for a session that had none', async () => {
    desktop.answers['plan-continuation'] = () => plan({ agentProfileId: undefined });
    const screen = await open();
    await tap(screen, 'Start');
    expect(sent()[0][1].options).not.toHaveProperty('agentProfileId');
  });

  it('brings the CLI of another agent picked', async () => {
    const screen = await open();
    await tap(screen, 'Night triage');
    expect(mockForm!.runtime).toBe('codex');
    await tap(screen, 'Start');
    expect(sent()[0][1]).toMatchObject({ runtime: 'codex', options: { agentProfileId: 'a2' } });
  });

  it('keeps the agent on a CLI picked by hand, and drops what was changed for the other', async () => {
    const screen = await open();
    await act(async () => mockForm!.onChange({ ...mockForm!.values, model: 'sonnet' }));
    await settle();
    await tap(screen, 'Codex');
    await tap(screen, 'Start');
    expect(sent()[0][1]).toMatchObject({ runtime: 'codex', options: { agentProfileId: 'a1' } });
    expect(sent()[0][1].options).not.toHaveProperty('agentOverrides');
  });

  it("sends the dialog's own changes on an older computer, and not after another CLI is picked", async () => {
    desktop.methods.delete('create-agent-profile');
    const screen = await open();
    await act(async () => mockForm!.onChange({ permissionMode: 'auto' }));
    await settle();
    desktop.answers['continue-session'] = () => ({ error: 'no' });
    await tap(screen, 'Start');
    expect(sent()[0][1].options).toEqual({ permissionMode: 'auto' });
    await tap(screen, 'Codex');
    await tap(screen, 'Claude Code');
    await tap(screen, 'Start');
    expect(sent()[1][1].options).toEqual({ permissionMode: 'acceptEdits' });
  });

  it('starts nothing while the agent is not read, and says why when it cannot be', async () => {
    desktop.answers['get-agents'] = () => new Promise(() => {});
    let screen = await open();
    expect(await press(screen, 'Start')).toBe(false);
    expect(sent()).toEqual([]);
    await unmountAll();
    newDesktop();
    newerDesktop();
    desktop.answers['plan-continuation'] = () => plan();
    desktop.answers['get-harnesses'] = () => [{ id: 'claude', label: 'Claude Code', enabled: true }];
    desktop.answers['get-effective-settings'] = () => ({});
    desktop.answers['get-agents'] = () => {
      throw new Error('Connection lost');
    };
    screen = await open();
    expect(shows(screen, 'Connection lost')).toBe(true);
    expect(await press(screen, 'Start')).toBe(false);
    expect(sent()).toEqual([]);
  });

  it('starts nothing before "Runs with" is on screen', async () => {
    desktop.answers['get-agent-profile'] = () => new Promise(() => {});
    const screen = await open();
    expect(await press(screen, 'Start')).toBe(false);
    expect(sent()).toEqual([]);
    expect(asked('check-agent-start')).toEqual([]);
  });

  it('starts nothing once the dialog was closed while the agent was checked', async () => {
    const wait = later();
    desktop.answers['check-agent-start'] = () => wait.promise;
    const screen = await open();
    await tap(screen, 'Start');
    await unmountAll();
    await wait.give({ ok: true, cli: 'claude', billing: 'unknown', problems: [], notes: [] });
    expect(sent()).toEqual([]);
    expect(mockPush).not.toHaveBeenCalled();
  });

  it('starts nothing when the check says no or the user does not go on', async () => {
    desktop.answers['check-agent-start'] = () => ({ ok: false, cli: 'claude', billing: 'unknown', problems: [{ level: 'stop', code: 'x', text: 'No login' }], notes: [] });
    const screen = await open();
    await tap(screen, 'Start');
    expect(said.last()).toMatchObject({ title: 'The agent cannot start', message: 'No login' });
    desktop.answers['check-agent-start'] = () => ({ ok: true, cli: 'claude', billing: 'unknown', problems: [{ level: 'warn', code: 'w', text: 'Quota low' }], notes: [] });
    await tap(screen, 'Start');
    await said.answer('Cancel');
    expect(sent()).toEqual([]);
    // Start is there again.
    await tap(screen, 'Start');
    await said.answer('Start anyway');
    expect(sent()).toHaveLength(1);
  });

  it('keeps the instructions when the computer does not start it, and sends once for two taps', async () => {
    const wait = later();
    desktop.answers['continue-session'] = () => wait.promise;
    const screen = await open();
    await type(screen, 'Instructions', 'Finish the basket');
    await tap(screen, 'Start');
    expect(await press(screen, 'Start')).toBe(false);
    await wait.give({ error: 'The folder is gone' });
    expect(said.last()).toMatchObject({ title: 'Could not start', message: 'The folder is gone' });
    expect(valueOf(screen, 'Instructions')).toBe('Finish the basket');
    expect(sent()).toHaveLength(1);
    expect(mockPush).not.toHaveBeenCalled();
  });

  it('shows nothing of agents on an older computer, and sends the settings of the dialog', async () => {
    desktop.methods.delete('create-agent-profile');
    const screen = await open();
    expect(shows(screen, 'Runs with')).toBe(false);
    expect(shows(screen, 'Reviewer')).toBe(false);
    await tap(screen, 'Start');
    expect(sent()[0][1].options).toEqual({ permissionMode: 'acceptEdits' });
    expect(asked('check-agent-start')).toEqual([]);
  });
});
