// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { act, createElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { Alert } from 'react-native';

import { pressText, textsOf } from '@/activity/testing/press';
import { asked, desktop, newDesktop, settle, show, unmountAll } from '@/agents/testing/desktop';
import { StartSheet, type StartRequest } from '@/components/project/StartSheet';
import type { SheetOption } from '@/components/Sheet';

const mockOpen = jest.fn();
const mockSend = jest.fn(async (..._args: unknown[]) => {});
let mockFactory: object | null = null;
let mockSheet: { options: SheetOption[]; title: string };
jest.mock('@/store/connection', () => jest.requireActual<typeof import('@/agents/testing/desktop')>('@/agents/testing/desktop').connection);
jest.mock('expo-router', () => ({ router: {} }));
jest.mock('@expo/vector-icons/Ionicons', () => ({ __esModule: true, default: () => null }));
jest.mock('@/projects/open-session', () => ({ useOpenSession: () => mockOpen }));
jest.mock('@/factory/mark-queries', () => ({ useFactoryMarks: () => mockFactory }));
jest.mock('@/factory/queries', () => ({ useFactorySend: () => ({ send: mockSend }) }));
jest.mock('@/factory/mark-model', () => ({ BUILD_LABEL: 'Build it', buildRequest: (key: string) => ({ key }) }));
jest.mock('../../Sheet', () => ({
  Sheet: (props: { options: SheetOption[]; title: string; children?: React.ReactNode }) => {
    mockSheet = props;
    return props.children ?? null;
  },
}));

const project = {
  id: 'p',
  name: 'Fernwood Shop',
  root: '/demo/shop',
  tracks: [
    { id: 't1', name: 'Checkout', cwd: '/demo/shop/checkout' },
    { id: 't2', name: 'Old', status: 'done' },
  ],
} as any;
const start = { title: 'Fix the basket', prompt: 'Fix the basket', planItem: 'item' } as unknown as StartRequest;
const sheet = (over: Partial<React.ComponentProps<typeof StartSheet>> = {}) => <StartSheet project={project} start={start} onClose={() => {}} {...over} />;
const labels = () => mockSheet.options.map((option) => option.label);
const choose = async (label: string) => {
  await act(async () => mockSheet.options.find((option) => option.label === label)!.onPress());
  await settle();
};
const launched = () => asked('launch-session').map(([spec]) => spec);

beforeEach(() => {
  newDesktop();
  mockFactory = null;
  desktop.answers['get-harnesses'] = () => [{ id: 'codex', label: 'Codex', enabled: true }];
  desktop.answers['launch-session'] = () => ({ sessionId: 's9' });
  mockOpen.mockClear();
  mockSend.mockClear();
  jest.spyOn(Alert, 'alert').mockImplementation(() => {});
});
afterEach(async () => {
  await unmountAll();
  jest.restoreAllMocks();
});

describe('starting from the plan on the phone', () => {
  it('offers each CLI in the project and in the tracks still open, and the agents to pick', async () => {
    const renderer = await show(sheet());
    expect(labels()).toEqual(['Codex in Fernwood Shop', 'Codex in Checkout']);
    expect(textsOf(renderer)).toEqual(['Agent', 'None', 'Reviewer', 'Night triage']);
    await choose('Codex in Checkout');
    expect(launched()).toEqual([{ mode: 'new', projectId: 'p', trackId: 't1', projectPath: '/demo/shop/checkout', runtime: 'codex', initialPrompt: 'Fix the basket', planItem: 'item' }]);
    expect(mockOpen).toHaveBeenCalledWith('s9', 'terminal');
  });

  it('has no agent field on a computer without agents, and offers Claude when it lists no CLI', async () => {
    desktop.methods.clear();
    desktop.answers['get-harnesses'] = () => [];
    const renderer = await show(sheet());
    expect(textsOf(renderer)).toEqual([]);
    expect(labels()).toEqual(['Claude in Fernwood Shop', 'Claude in Checkout']);
  });

  it("starts each place's default agent on the agent's own CLI, after its check", async () => {
    desktop.answers['get-agent-defaults'] = () => ({ project: 'a1', tracks: { t1: 'a2' } });
    await show(sheet());
    expect(labels()).toEqual(['Reviewer in Fernwood Shop', 'Night triage in Checkout']);
    await choose('Night triage in Checkout');
    expect(asked('check-agent-start')).toEqual([[{ profileId: 'a2', projectId: 'p', projectPath: '/demo/shop/checkout', cli: null, readOnly: false }]]);
    const [spec] = launched() as Record<string, unknown>[];
    expect(spec).toMatchObject({ options: { agentProfileId: 'a2' }, trackId: 't1' });
    expect(spec).not.toHaveProperty('runtime');
  });

  it('takes the agent picked in the sheet for every place', async () => {
    const renderer = await show(sheet());
    await pressText(renderer, 'Night triage');
    expect(labels()).toEqual(['Night triage in Fernwood Shop', 'Night triage in Checkout']);
  });

  it('does not start when the check says no, and says why', async () => {
    desktop.answers['get-agent-defaults'] = () => ({ project: 'a1', tracks: {} });
    desktop.answers['check-agent-start'] = () => ({ ok: false, cli: 'claude', billing: 'unknown', problems: [{ level: 'stop', code: 'x', text: 'No login' }], notes: [] });
    await show(sheet());
    await choose('Reviewer in Fernwood Shop');
    expect(launched()).toEqual([]);
    expect(Alert.alert).toHaveBeenCalledWith('The agent cannot start', 'No login', [{ text: 'OK' }]);
  });

  it('does not start when the user does not go on after a warning', async () => {
    desktop.answers['get-agent-defaults'] = () => ({ project: 'a1', tracks: {} });
    desktop.answers['check-agent-start'] = () => ({ ok: true, cli: 'claude', billing: 'unknown', problems: [{ level: 'warn', code: 'x', text: 'Quota low' }], notes: [] });
    jest.mocked(Alert.alert).mockImplementation((_title, _text, buttons) => buttons![0].onPress!());
    await show(sheet());
    await choose('Reviewer in Fernwood Shop');
    expect(launched()).toEqual([]);
    expect(Alert.alert).toHaveBeenCalledTimes(1);
  });

  it('holds every start while the default agent cannot be read, and None lets go', async () => {
    desktop.answers['get-agent-defaults'] = () => {
      throw new Error('Timed out');
    };
    const renderer = await show(sheet());
    expect(mockSheet.options.every((option) => option.disabled)).toBe(true);
    expect(textsOf(renderer)).toContain('The default agent could not be read: Timed out. Choose an agent or None.');
    await pressText(renderer, 'None');
    expect(mockSheet.options.some((option) => option.disabled)).toBe(false);
  });

  it('says so too when the list of the agents cannot be read', async () => {
    desktop.answers['get-agents'] = () => {
      throw new Error('Connection lost');
    };
    const renderer = await show(sheet());
    expect(textsOf(renderer)).toEqual(['Agent', 'None', 'The default agent could not be read: Connection lost. Choose an agent or None.']);
  });

  it.each([
    [{ error: 'The folder is gone' }, 'The folder is gone'],
    [{}, 'Could not start the session'],
  ])('says why the computer did not start it: %j', async (answer, message) => {
    desktop.answers['launch-session'] = () => answer;
    await show(sheet());
    await choose('Codex in Fernwood Shop');
    expect(Alert.alert).toHaveBeenCalledWith('Could not start the session', message);
    expect(mockOpen).not.toHaveBeenCalled();
  });

  it('has the factory first for an item it can build', async () => {
    mockFactory = {};
    await show(sheet({ start: { ...start, factoryKey: 'k' } as StartRequest }));
    expect(labels()[0]).toBe('Build it');
    await choose('Build it');
    expect(mockSend).toHaveBeenCalledWith({ key: 'k' });
    expect(launched()).toEqual([]);
  });

  it('is closed with nothing to start on', async () => {
    await show(createElement(StartSheet, { project, start: null, onClose: () => {} }));
    expect(mockSheet.title).toBe('');
    await choose('Codex in Fernwood Shop');
    expect(launched()).toEqual([]);
  });
});
