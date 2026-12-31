// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { Alert } from 'react-native';

import { AGENT_KEYS, agentStaleKeys } from '@/agents/events';
import { agentKey, askAgents, readAgentsAgain, useAgentRead, useAgentRequest, useAgentSend } from '@/agents/api';
import { useCanEditAgents } from '@/agents/queries';
import { asked, desktop, hook, newDesktop, request, settle, unmountAll } from '@/agents/testing/desktop';
import { held } from '@/agents/testing/screens';
import { queryClient } from '@/remote/query';

jest.mock('@/store/connection', () => jest.requireActual<typeof import('@/agents/testing/desktop')>('@/agents/testing/desktop').connection);

beforeEach(() => {
  newDesktop();
  jest.spyOn(Alert, 'alert').mockImplementation(() => {});
  desktop.methods = new Set(['get-agent-profiles', 'get-agent-profile', 'create-agent-profile']);
  Object.assign(desktop.answers, { 'get-agent-profiles': () => ['all'], 'get-agent-profile': (params: any[]) => ({ id: params[0] }) });
});
afterEach(unmountAll);

describe('a read of the agents', () => {
  it('not asked yet does not take the place of one with no parameters', async () => {
    // The one with no parameters is asked after one that waits for its id.
    const reads = await hook(() => ({ waiting: useAgentRead('get-agent-profiles', null), all: useAgentRead('get-agent-profiles', []) }));
    expect(asked('get-agent-profiles')).toEqual([[]]);
    expect(reads.current.all.data).toEqual(['all']);
    expect(reads.current.waiting.data).toBeUndefined();
  });

  it('holds the refusal of the computer as its error', async () => {
    desktop.answers['get-agent-profile'] = () => ({ error: 'No such agent.' });
    const read = await hook(() => useAgentRead('get-agent-profile', ['x']));
    expect(read.current.error?.message).toBe('No such agent.');
    expect(read.current.data).toBeUndefined();
  });

  it.each([
    ['a computer without the method', () => desktop.methods.clear(), false, true],
    ['a computer that is away', () => (desktop.state.status = { state: 'offline' }), true, false],
  ])('asks nothing of %s', async (_, set, supported, online) => {
    set();
    const read = await hook(() => useAgentRead('get-agent-profile', ['x']));
    expect([read.current.supported, read.current.online, read.current.loading]).toEqual([supported, online, false]);
    expect(request).not.toHaveBeenCalled();
  });

  it('is asked again after a write of this device', async () => {
    await hook(() => useAgentRead('get-agent-profiles', []));
    await act(async () => readAgentsAgain());
    await settle();
    expect(asked('get-agent-profiles')).toHaveLength(2);
  });

  it('gives the longer time it is asked to wait', async () => {
    await hook(() => useAgentRead('get-agent-profiles', [], { timeoutMs: 9000 }));
    expect(request.mock.calls[0]).toEqual(['get-agent-profiles', [], { timeoutMs: 9000 }]);
    expect(agentKey('get-agent-profile', ['a'])).toEqual(['agent', 'get-agent-profile', 'a']);
  });
});

describe('a write', () => {
  it('for a form keeps the refusal until the next one, and is busy meanwhile', async () => {
    desktop.answers['create-agent-profile'] = () => ({ error: 'Taken.' });
    const form = await hook(() => useAgentRequest());
    let answer: unknown = 'unset';
    await act(async () => {
      answer = await form.current.run('create-agent-profile', [{}]);
    });
    await form.again();
    expect([answer, form.current.error, form.current.busy]).toEqual([null, 'Taken.', false]);
    const slow = held<unknown>();
    desktop.answers['create-agent-profile'] = slow.answer;
    await act(async () => void form.current.run('create-agent-profile', [{}]));
    await form.again();
    expect([form.current.error, form.current.busy]).toEqual([null, true]);
    await slow.give({ id: 'a9' });
    await form.again();
    expect(form.current.busy).toBe(false);
    desktop.answers['create-agent-profile'] = () => {
      throw 'gone';
    };
    await act(async () => void (await form.current.run('create-agent-profile', [{}])));
    await form.again();
    expect(form.current.error).toBe('gone');
    await act(async () => form.current.clear());
    await form.again();
    expect(form.current.error).toBeNull();
    expect(request.mock.calls[0][2 as never]).toEqual({ timeoutMs: 120_000 });
  });

  it('for a button tells the refusal in an alert', async () => {
    desktop.answers['create-agent-profile'] = () => ({ error: 'Taken.' });
    const button = await hook(() => useAgentSend());
    await act(async () => void (await button.current.send('create-agent-profile', [{}])));
    expect(Alert.alert).toHaveBeenCalledWith('That did not work', 'Taken.');
    desktop.answers['create-agent-profile'] = () => ({ id: 'a9' });
    await expect(askAgents('create-agent-profile', [{}])).resolves.toEqual({ id: 'a9' });
  });
});

describe('whether agents can be changed from here', () => {
  it('holds the last answer while the connection is down, and takes the next one', async () => {
    const can = await hook(() => useCanEditAgents());
    expect(can.current).toBe(true);
    desktop.state.status = { state: 'offline' };
    desktop.methods.clear();
    await can.again();
    expect(can.current).toBe(true);
    desktop.state.status = { state: 'online' };
    await can.again();
    expect(can.current).toBe(false);
  });
});

describe('what an event of the computer makes old', () => {
  const methodsOf = (event: string) => agentStaleKeys(event as never).map((key) => key.join('/'));

  it.each([
    ['agent-profiles-changed', AGENT_KEYS.map((key) => key.join('/'))],
    ['unattended-changed', ['agent']],
    ['session-changes-changed', ['agent/get-file-conflicts', 'agent/get-file-sessions', 'agent/get-branch-report', 'agent/get-agent-experience']],
    ['session-pull-requests-changed', ['agent/get-branch-report']],
    ['something-else', []],
  ])('%s', (event, keys) => {
    expect(methodsOf(event)).toEqual(keys);
  });

  it('covers every read of the screens', () => {
    queryClient.setQueryData(agentKey('get-agent-profiles'), []);
    for (const queryKey of AGENT_KEYS) void queryClient.invalidateQueries({ queryKey: [...queryKey] });
    expect(queryClient.getQueryState(agentKey('get-agent-profiles'))?.isInvalidated).toBe(true);
  });
});
