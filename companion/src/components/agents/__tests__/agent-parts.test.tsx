// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';

import { pressLabel, pressText, textsOf } from '@/activity/testing/press';
import { asked, desktop, newDesktop, settle, show, unmountAll } from '@/agents/testing/desktop';
import { useNewAgent } from '@/agents/useNewAgent';
import { AgentBadge, AgentMark } from '@/components/agents/AgentBadge';
import { AgentField } from '@/components/agents/AgentField';
import { RunsAs } from '@/components/agents/RunsAs';
import { ScheduleAgentNote } from '@/components/agents/ScheduleAgentNote';

const mockRouter = { push: jest.fn() };
jest.mock('react-native-keyboard-controller', () => jest.requireActual('react-native-keyboard-controller/jest'));
jest.mock('expo-router', () => ({ router: { push: (to: unknown) => mockRouter.push(to) } }));
jest.mock('@expo/vector-icons/Ionicons', () => ({ __esModule: true, default: () => null }));
jest.mock('@/store/connection', () => jest.requireActual<typeof import('@/agents/testing/desktop')>('@/agents/testing/desktop').connection);

beforeEach(() => {
  newDesktop();
  mockRouter.push.mockClear();
});
afterEach(unmountAll);

const problem = (level: 'stop' | 'warn', text: string) => ({ level, code: text, text });

function Field({ asking }: { asking?: string }) {
  const state = useNewAgent(asking, { off: false, projectId: 'p', trackId: undefined, projectPath: '/demo/shop', runtime: null });
  return <AgentField state={state} />;
}

describe("a session's mark", () => {
  it('names its agent to a screen reader, and is absent for a session of no agent', async () => {
    const renderer = await show(
      <>
        <AgentMark name="Reviewer" />
        <AgentMark name={null} />
        <AgentBadge icon="search" color="blue" />
      </>,
    );
    expect(renderer.container.queryAll((node) => node.props.accessibilityLabel === 'agent Reviewer')).not.toHaveLength(0);
    expect(textsOf(renderer)).toHaveLength(1);
  });
});

describe('the Agent field of New session', () => {
  it('is not there when the computer has no agent', async () => {
    desktop.answers['get-agents'] = () => ({ agents: [] });
    expect(textsOf(await show(<Field />))).toEqual([]);
  });

  it("offers None and each agent, and shows the chosen one's check in the order that matters", async () => {
    desktop.answers['check-agent-start'] = () => ({ ok: false, cli: 'claude', billing: 'usage', problems: [problem('stop', 'No login'), problem('warn', 'Quota low')], notes: ['Runs in a sandbox.'] });
    const renderer = await show(<Field />);
    expect(textsOf(renderer)).toEqual(['Agent', 'None', 'Reviewer', 'Night triage']);
    expect(await pressText(renderer, 'Reviewer')).toBe(true);
    await settle();
    expect(textsOf(renderer).slice(4)).toEqual(['Model, effort and permissions come from the agent and the folder.', 'Read only', 'No login', 'Quota low', 'Billed by usage.', 'Runs in a sandbox.']);
    expect(await pressText(renderer, 'None')).toBe(true);
    await settle();
    expect(textsOf(renderer)).toEqual(['Agent', 'None', 'Reviewer', 'Night triage']);
  });

  it('asks the check again with Read only on', async () => {
    const renderer = await show(<Field asking="a1" />);
    const toggle = renderer.container.queryAll((node) => node.props.accessibilityLabel === 'Read only')[0];
    await act(async () => (toggle.props.onChange as (event: object) => void)({ nativeEvent: { value: true } }));
    await settle();
    expect(asked('check-agent-start').map(([start]) => (start as { readOnly: boolean }).readOnly)).toEqual([false, true]);
  });

  it('says it is checking while the computer has not answered', async () => {
    desktop.answers['check-agent-start'] = () => new Promise(() => {});
    expect(textsOf(await show(<Field asking="a1" />))).toContain('Checking before the start…');
  });

  it.each([
    ["the computer's refusal of the check", () => ({ error: 'This agent cannot be used.' }), 'This agent cannot be used.'],
    [
      'why the check could not be read',
      () => {
        throw new Error('Timed out');
      },
      'Timed out',
    ],
  ])('shows %s', async (_name, answer, text) => {
    desktop.answers['check-agent-start'] = answer;
    expect(textsOf(await show(<Field asking="a1" />))).toContain(text);
  });

  it('says an asked agent is gone, and why the default could not be read', async () => {
    expect(textsOf(await show(<Field asking="removed" />))).toContain('That agent cannot be used any more. Choose another one.');
    await unmountAll();
    desktop.answers['get-agent-defaults'] = () => {
      throw new Error('Connection lost');
    };
    expect(textsOf(await show(<Field />))).toContain('Connection lost');
  });
});

describe('the line under a session header', () => {
  const session = (over: object) => ({ sessionId: 's1', projectPath: '/demo/shop', ...over });

  it('names the agent and opens its page', async () => {
    const renderer = await show(<RunsAs session={session({ agentId: 'a1', agentName: 'Reviewer' })} />);
    expect(textsOf(renderer)).toEqual(['Agent: Reviewer']);
    expect(await pressLabel(renderer, 'Agent: Reviewer')).toBe(true);
    expect(mockRouter.push).toHaveBeenCalledWith({ pathname: '/agents/[id]', params: { id: 'a1' } });
  });

  it('is marked while pressed', async () => {
    const renderer = await show(<RunsAs session={session({ agentId: 'a1' })} />);
    type Fiber = { memoizedProps?: { style?: unknown }; return: Fiber | null };
    let at = renderer.container.queryAll((node) => node.type === 'Text')[0].unstable_fiber as unknown as Fiber | null;
    while (at && typeof at.memoizedProps?.style !== 'function') at = at.return;
    const style = at!.memoizedProps!.style as (state: { pressed: boolean }) => unknown;
    expect(JSON.stringify(style({ pressed: true }))).not.toBe(JSON.stringify(style({ pressed: false })));
  });

  it('says a removed agent is removed', async () => {
    expect(textsOf(await show(<RunsAs session={session({ agentId: 'a1' })} />))).toEqual(['Agent: removed']);
  });

  it('is absent without a session, without an agent, and with a computer that has none', async () => {
    expect(textsOf(await show(<RunsAs session={undefined} />))).toEqual([]);
    expect(textsOf(await show(<RunsAs session={session({})} />))).toEqual([]);
    desktop.methods.clear();
    expect(textsOf(await show(<RunsAs session={session({ agentId: 'a1' })} />))).toEqual([]);
  });
});

describe("a task's agent in its form", () => {
  it('says it is chosen on the computer, with the warning when there is one', async () => {
    const task = { agentProfileId: 'a1', agentName: 'Night triage' } as any;
    expect(textsOf(await show(<ScheduleAgentNote task={task} />))).toEqual(['Runs with agent Night triage. The agent of a task is chosen on the computer.']);
    expect(textsOf(await show(<ScheduleAgentNote task={{ ...task, agentNote: 'session' }} />))).toHaveLength(2);
  });

  it('says nothing for a task with no agent', async () => {
    expect(textsOf(await show(<ScheduleAgentNote task={{} as any} />))).toEqual([]);
  });
});
