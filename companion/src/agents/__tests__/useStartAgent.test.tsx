// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { Alert, type AlertButton, type AlertOptions } from 'react-native';

import { agent, asked, desktop, hook, newDesktop, settle, unmountAll } from '@/agents/testing/desktop';
import { useMayStartAgent, useStartAgent } from '@/agents/useStartAgent';
import { queryClient } from '@/remote/query';

jest.mock('@/store/connection', () => jest.requireActual<typeof import('@/agents/testing/desktop')>('@/agents/testing/desktop').connection);

beforeEach(newDesktop);
afterEach(async () => {
  await unmountAll();
  jest.restoreAllMocks();
});

const failing = () => {
  throw new Error('Timed out');
};

describe('the agent of a start from the sheet', () => {
  it('is the default of each place, until one is picked for this start only', async () => {
    desktop.answers['get-agent-defaults'] = () => ({ project: 'a1', tracks: { t1: 'a2' } });
    let start: object | null = {};
    const state = await hook(() => useStartAgent('p', start));
    expect([state.current.agentOf(null)?.id, state.current.agentOf('t1')?.id, state.current.shown?.id]).toEqual(['a1', 'a2', 'a1']);
    await act(async () => state.current.choose(null));
    expect([state.current.agentOf(null), state.current.agentOf('t1')]).toEqual([null, null]);
    start = {};
    await state.again();
    expect(state.current.agentOf('t1')?.id).toBe('a2');
  });

  it('reads no default while the sheet is closed', async () => {
    await hook(() => useStartAgent('p', null));
    expect(asked('get-agent-defaults')).toEqual([]);
  });

  it('waits for the list of the agents too, not only for the defaults', async () => {
    let answer = (_value: unknown) => {};
    desktop.answers['get-agent-defaults'] = () => ({ project: 'a1', tracks: {} });
    desktop.answers['get-agents'] = () => new Promise((resolve) => (answer = resolve));
    const state = await hook(() => useStartAgent('p', desktop));
    expect(state.current.waiting).toBe(true);
    await act(async () => answer({ agents: [agent('a1')] }));
    await settle();
    expect(state.current.waiting).toBe(false);
    expect(state.current.agentOf(null)?.id).toBe('a1');
  });

  it.each(['get-agents', 'get-agent-defaults'])('waits and says why when %s fails, until the user picks', async (method) => {
    desktop.answers[method] = failing;
    const state = await hook(() => useStartAgent('p', desktop));
    expect(state.current).toMatchObject({ waiting: true, failed: 'Timed out' });
    await act(async () => state.current.choose(null));
    expect(state.current).toMatchObject({ waiting: false, failed: null });
  });

  it('keeps the agents it has read when reading them again fails', async () => {
    const state = await hook(() => useStartAgent('p', desktop));
    desktop.answers['get-agents'] = failing;
    await act(() => queryClient.refetchQueries({ queryKey: ['agents'] }));
    await settle();
    expect(asked('get-agents')).toHaveLength(2);
    expect(state.current).toMatchObject({ waiting: false, failed: null });
    expect(state.current.agents).toHaveLength(2);
  });

  it('offers nothing and waits for nothing on a computer without agents', async () => {
    desktop.methods.clear();
    const state = await hook(() => useStartAgent('p', desktop));
    expect(state.current).toMatchObject({ agents: [], shown: null, waiting: false, failed: null });
  });
});

describe('the check before a start from the sheet', () => {
  const answering =
    (ok: boolean, ...texts: string[]) =>
    () => ({ ok, cli: 'claude', billing: 'unknown', problems: texts.map((text) => ({ level: ok ? 'warn' : 'stop', code: text, text })), notes: [] });
  const run = async () => {
    const may = await hook(useMayStartAgent);
    return may.current(agent('a1'), 'p', '/demo/shop');
  };
  const onAlert = (act_: (buttons: AlertButton[], options?: AlertOptions) => void) => jest.spyOn(Alert, 'alert').mockImplementation((_title, _text, buttons, options) => act_(buttons!, options));

  it('asks about the agent on its own CLI, and goes on when nothing is wrong', async () => {
    await expect(run()).resolves.toBe(true);
    expect(asked('check-agent-start')).toEqual([[{ profileId: 'a1', projectId: 'p', projectPath: '/demo/shop', cli: null, readOnly: false }]]);
  });

  it('goes on without asking a computer that has no check', async () => {
    desktop.methods.delete('check-agent-start');
    await expect(run()).resolves.toBe(true);
    expect(asked('check-agent-start')).toEqual([]);
  });

  it('stops with the words of the computer', async () => {
    const alert = onAlert(() => {});
    desktop.answers['check-agent-start'] = () => ({ error: 'This agent cannot be used.' });
    await expect(run()).resolves.toBe(false);
    expect(alert).toHaveBeenLastCalledWith('The agent cannot start', 'This agent cannot be used.');
    desktop.answers['check-agent-start'] = answering(false, 'No login', 'No folder');
    await expect(run()).resolves.toBe(false);
    expect(alert).toHaveBeenLastCalledWith('The agent cannot start', 'No login\n\nNo folder', [{ text: 'OK' }]);
  });

  it.each([
    ['Start anyway', true],
    ['Cancel', false],
  ])('asks after a warning, and %s answers %s', async (label, expected) => {
    desktop.answers['check-agent-start'] = answering(true, 'Quota almost used');
    const alert = onAlert((buttons) => buttons.find((b) => b.text === label)!.onPress!());
    await expect(run()).resolves.toBe(expected);
    expect(alert).toHaveBeenCalledWith('Before the agent starts', 'Quota almost used', expect.anything(), expect.anything());
  });

  it('does not start when the question is dismissed', async () => {
    desktop.answers['check-agent-start'] = answering(true, 'Quota almost used');
    onAlert((_buttons, options) => options!.onDismiss!());
    await expect(run()).resolves.toBe(false);
  });
});
