// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { act } from 'react';

import { useAgentRead } from '@/agents/api';
import { asked, desktop, hook, newDesktop, settle, unmountAll } from '@/agents/testing/desktop';
import { computer, figures, nav, resetNav, row, watchAlerts } from '@/agents/testing/roster-words';
import { useAgentAccounts } from '@/agents/roster/useAgentAccounts';
import { useAgentCommands } from '@/agents/roster/useAgentCommands';
import { useAgentJumps } from '@/agents/roster/useAgentJumps';
import { useDefaultChoice, useProjectRoleChoice } from '@/agents/roster/useRoleChoice';
import { useSessionFacts } from '@/agents/roster/useSessionFacts';
import { hasDraft, setDraft } from '@/agents/words/drafts';
import type { SheetOption } from '@/components/Sheet';

jest.mock('@/store/connection', () => jest.requireActual<typeof import('@/agents/testing/desktop')>('@/agents/testing/desktop').connection);
jest.mock('expo-router', () => jest.requireActual<typeof import('@/agents/testing/roster-words')>('@/agents/testing/roster-words').expoRouter);
jest.mock('@/store/prefs', () => ({ loadPrefs: () => ({}), savePrefs: () => {} }));

beforeEach(() => {
  newDesktop();
  resetNav();
});
afterEach(async () => {
  await unmountAll();
  jest.restoreAllMocks();
});

const run = async (options: SheetOption[], label: string) => {
  await act(async () => {
    options.find((option) => option.label === label)!.onPress();
  });
  await settle();
};
const labels = (options: SheetOption[]) => options.map((option) => option.label);

describe('what can be done with an agent', () => {
  it('offers on a row what an approved, not approved and archived agent can take', async () => {
    const commands = await hook(() => useAgentCommands());
    expect(labels(commands.current.rowMenu(row()))).toEqual(['New session', 'Duplicate', 'Export…', 'Archive', 'Delete…']);
    const unread = commands.current.rowMenu(row({ approved: false }));
    expect(labels(unread)).toEqual(['New session', 'Approve…', 'Duplicate', 'Export…', 'Archive', 'Delete…']);
    expect(unread[0]).toMatchObject({ disabled: true, hint: expect.any(String) });
    await run(unread, 'Approve…');
    expect(nav.push).toHaveBeenLastCalledWith({ pathname: '/agents/[id]', params: { id: 'a1', tab: 'overview' } });
    expect(labels(commands.current.manage(row({ status: 'archived' })))).toContain('Unarchive');
    await run(commands.current.rowMenu(row()), 'New session');
    expect(nav.push).toHaveBeenLastCalledWith({ pathname: '/new', params: { agent: 'a1' } });
    await run(commands.current.manage(row()), 'Export…');
    expect(nav.push).toHaveBeenLastCalledWith({ pathname: '/agents/export', params: { id: 'a1' } });
  });

  it('archives, brings back and duplicates, one change at a time', async () => {
    let free!: () => void;
    computer({ 'set-agent-profile-status': () => new Promise<void>((resolve) => (free = resolve)).then(() => ({})), 'duplicate-agent-profile': () => ({ id: 'a9' }) });
    const commands = await hook(() => useAgentCommands());
    const archive = commands.current.manage(row()).find((option) => option.label === 'Archive')!;
    await act(async () => {
      archive.onPress();
      archive.onPress();
    });
    await run(commands.current.manage(row()), 'Duplicate');
    expect(asked('set-agent-profile-status')).toEqual([['a1', 'archived']]);
    expect(asked('duplicate-agent-profile')).toEqual([]);
    await act(async () => free());
    await settle();
    await run(commands.current.manage(row()), 'Duplicate');
    expect(asked('duplicate-agent-profile')).toEqual([['a1']]);
    expect(nav.push).toHaveBeenLastCalledWith({ pathname: '/agents/[id]', params: { id: 'a9', tab: 'settings' } });
    await run(commands.current.manage(row({ status: 'archived' })), 'Unarchive');
    expect(asked('set-agent-profile-status').at(-1)).toEqual(['a1', 'active']);
  });

  it('opens no page when the computer refuses the duplicate, and says why', async () => {
    const alerts = watchAlerts();
    computer({ 'duplicate-agent-profile': () => ({ error: 'No room.' }) });
    const commands = await hook(() => useAgentCommands());
    await run(commands.current.manage(row()), 'Duplicate');
    expect(alerts.last()).toEqual(['That did not work', 'No room.']);
    expect(nav.push).not.toHaveBeenCalled();
  });

  it('deletes only after a yes, drops the unsaved text and says which tasks were paused', async () => {
    const alerts = watchAlerts();
    const gone = jest.fn();
    computer({ 'delete-agent-profile': () => ({ pausedSchedules: 2 }) });
    setDraft('a1', 'Not saved.', 'Saved.');
    const commands = await hook(() => useAgentCommands(gone));
    await run(commands.current.manage(row()), 'Delete…');
    expect(alerts.last()[0]).toBe('Delete the agent "Reviewer"?');
    expect(alerts.last()[1]).toContain('scheduled tasks are paused');
    expect(asked('delete-agent-profile')).toEqual([]);
    expect(hasDraft('a1')).toBe(true);
    await alerts.press('Delete');
    expect(asked('delete-agent-profile')).toEqual([['a1']]);
    expect(hasDraft('a1')).toBe(false);
    expect(gone).toHaveBeenCalledTimes(1);
    expect(alerts.last()[0]).toBe('2 scheduled tasks of this agent were paused.');
  });

  it('keeps the unsaved text and stays on the page when the delete is refused', async () => {
    const alerts = watchAlerts();
    const gone = jest.fn();
    computer({ 'delete-agent-profile': () => ({ error: 'It is at work.' }) });
    setDraft('a1', 'Not saved.', 'Saved.');
    const commands = await hook(() => useAgentCommands(gone));
    await run(commands.current.manage(row()), 'Delete…');
    await alerts.press('Delete');
    expect(hasDraft('a1')).toBe(true);
    expect(gone).not.toHaveBeenCalled();
  });

  it('says nothing after a delete that paused no task', async () => {
    const alerts = watchAlerts();
    computer({ 'delete-agent-profile': () => ({ pausedSchedules: 0 }) });
    const commands = await hook(() => useAgentCommands());
    await run(commands.current.manage(row()), 'Delete…');
    await alerts.press('Delete');
    expect(alerts.spy).toHaveBeenCalledTimes(1);
  });
});

describe('the place of an agent in a project', () => {
  const rows = [row(), row({ id: 'a2', name: 'Triage', approved: false })];
  const settings = (roles: Record<string, string>, defaults = { project: null as string | null, tracks: {} as Record<string, string> }) =>
    computer({ 'get-agent-profiles': () => rows, 'get-agent-defaults': () => defaults, 'set-agent-default': () => ({}), 'get-agent-landing-settings': () => ({ roles }), 'set-agent-project-role': () => ({}) });

  it('saves the default of a project and of a track, none as null', async () => {
    settings({}, { project: null, tracks: { t1: 'a1' } });
    const project = await hook(() => useDefaultChoice('project', 'p', 'p', 'None'));
    expect(project.current.choices).toEqual([
      { key: '', label: 'None' },
      { key: 'a1', label: 'Reviewer' },
    ]);
    await act(async () => {
      project.current.pick('');
      project.current.pick('a1');
      project.current.pick('a1');
    });
    await settle();
    expect(asked('set-agent-default')).toEqual([['project', 'p', 'a1']]);
    const track = await hook(() => useDefaultChoice('track', 'p', 't1', 'Project’s agent'));
    expect(track.current.chosen).toBe('a1');
    await act(async () => track.current.pick(''));
    await settle();
    expect(asked('set-agent-default').at(-1)).toEqual(['track', 't1', null]);
  });

  it('keeps a saved one that cannot start in the list, with why', async () => {
    settings({ fixer: 'a2' });
    const fixer = await hook(() => useProjectRoleChoice('p', 'fixer', 'A plain session'));
    expect(fixer.current.chosen).toBe('a2');
    expect(fixer.current.choices).toContainEqual({ key: 'a2', label: 'Triage (cannot start)' });
    await act(async () => {
      fixer.current.pick('a2');
      fixer.current.pick('');
      fixer.current.pick('a1');
    });
    await settle();
    expect(asked('set-agent-project-role')).toEqual([['p', 'fixer', null]]);
    await act(async () => fixer.current.pick('a1'));
    await settle();
    expect(asked('set-agent-project-role').at(-1)).toEqual(['p', 'fixer', 'a1']);
  });

  it('is not shown, and reads nothing of the project, with a computer from before', async () => {
    computer({ 'get-agent-defaults': () => ({ project: null, tracks: {} }) });
    const project = await hook(() => useDefaultChoice('project', 'p', 'p', 'None'));
    const fixer = await hook(() => useProjectRoleChoice('p', 'fixer', 'A plain session'));
    expect([project.current.shown, fixer.current.shown]).toEqual([false, false]);
    expect(asked('get-agent-defaults')).toEqual([]);
    expect(asked('get-agent-landing-settings')).toEqual([]);
  });

  it('is not shown while there is no agent to pick', async () => {
    computer({ 'get-agent-profiles': () => [], 'get-agent-landing-settings': () => ({ roles: {} }), 'set-agent-project-role': () => ({}) });
    const fixer = await hook(() => useProjectRoleChoice('p', 'fixer', 'A plain session'));
    expect(fixer.current.shown).toBe(false);
  });
});

describe('the jumps of the palette', () => {
  it('lists every agent of a computer that has their profiles, and opens its page', async () => {
    computer({ 'get-agent-profiles': () => [row({ approved: false })], 'get-agents': () => ({ agents: [] }) });
    const jumps = await hook(useAgentJumps);
    expect(jumps.current.map((command) => command.label)).toEqual(['Go to agent Reviewer']);
    jumps.current[0]!.run();
    expect(nav.push).toHaveBeenLastCalledWith({ pathname: '/agents/[id]', params: { id: 'a1' } });
  });

  it('lists those that can start with a computer from before', async () => {
    const jumps = await hook(useAgentJumps);
    expect(jumps.current.map((command) => command.id)).toEqual(['agent:a1', 'agent:a2']);
  });
});

describe('what the pages read besides the agent', () => {
  it('asks the accounts only of a computer that has them', async () => {
    const accounts = await hook(useAgentAccounts);
    expect(accounts.current).toEqual([]);
    expect(asked('get-claude-accounts')).toEqual([]);
    computer({ 'get-claude-accounts': () => ({ accounts: [{ id: '/x', label: 'Work' }] }) });
    const known = await hook(useAgentAccounts);
    expect(known.current).toEqual([{ id: '/x', label: 'Work' }]);
  });

  it('says which agent and session work now, which await something, and names a session it knows', async () => {
    desktop.answers['get-projects'] = () => [
      {
        sessions: [
          { sessionId: 's1', agentId: 'a1', name: 'Fix the basket' },
          { sessionId: 's2', agentId: 'a2', name: 'Old' },
        ],
      },
    ];
    desktop.state.live = { s1: { busy: true }, s2: { busy: true, exited: true } };
    const facts = await hook(useSessionFacts);
    expect([facts.current.isAgentBusy('a1'), facts.current.isAgentBusy('a2'), facts.current.isBusy('s2')]).toEqual([true, false, false]);
    const awaiting = { since: 1, until: 2, for: [{ kind: 'time', at: 2 }] };
    desktop.state.live = { s1: { busy: true, awaiting }, s2: { awaiting } };
    const waits = await hook(useSessionFacts);
    expect([waits.current.isAgentAwaiting('a1'), waits.current.isAgentAwaiting('a2')]).toEqual([false, true]);
    expect([facts.current.nameOf('s1'), facts.current.nameOf('gone')]).toEqual(['Fix the basket', 'another session']);
    desktop.state.live = {};
  });

  // Seen on Android: the list said "Wrong parameters" because a read not asked yet held the key of the one without parameters.
  it('does not let a read that waits for its parameter take the one without parameters', async () => {
    computer({ 'get-agent-profiles': () => [row({ figures: figures() })] });
    const both = await hook(() => ({ waiting: useAgentRead('get-agent-profiles', null), list: useAgentRead('get-agent-profiles', []) }));
    expect(asked('get-agent-profiles')).toEqual([[]]);
    expect(both.current.waiting.data).toBeUndefined();
    expect(both.current.list.data).toHaveLength(1);
  });
});
