// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';

import { asked, desktop, newDesktop, settle, show, unmountAll } from '@/agents/testing/desktop';
import { alerts, later, newerDesktop, press, shows, tap } from '@/agents/testing/knowledge-actions';
import { StartSheet, type StartRequest } from '@/components/project/StartSheet';
import { useStartOnItem } from '@/components/project/useStartOnItem';
import { AWAY_WORDS } from '@axiboard/shared/agents-away-unattended';

// The Start sheet with a computer that can make agents: nothing of an agent starts before what it runs with was shown.

const mockOpen = jest.fn();
let mockForm: { values: Record<string, unknown>; onChange: (next: object) => void } | null = null;
let mockProject: object | undefined;
jest.mock('@/store/connection', () => jest.requireActual<typeof import('@/agents/testing/desktop')>('@/agents/testing/desktop').connection);
jest.mock('@/components/Sheet', () => jest.requireActual<typeof import('@/agents/testing/knowledge-actions')>('@/agents/testing/knowledge-actions').sheet);
jest.mock('expo-router', () => ({ router: { push: () => {} } }));
jest.mock('@expo/vector-icons/Ionicons', () => ({ __esModule: true, default: () => null }));
jest.mock('@/projects/open-session', () => ({ useOpenSession: () => mockOpen }));
jest.mock('@/projects/queries', () => ({ useProject: () => ({ project: mockProject }) }));
jest.mock('@/factory/mark-queries', () => ({ useFactoryMarks: () => null }));
jest.mock('@/factory/queries', () => ({ useFactorySend: () => ({ send: jest.fn() }) }));
jest.mock('@/factory/mark-model', () => ({ BUILD_LABEL: 'Build it', buildRequest: () => ({}) }));
jest.mock('@/components/OptionsForm', () => ({
  OptionsForm: (props: typeof mockForm) => {
    mockForm = props;
    return null;
  },
}));

const project = {
  id: 'p',
  name: 'Fernwood Shop',
  root: '/demo/shop',
  tracks: [
    { id: 't1', name: 'Checkout', cwd: '/demo/shop/checkout' },
    { id: 't2', name: 'Search' },
  ],
} as any;
const request = (file = 'plan') => ({ title: 'Fix the basket', prompt: 'Fix the basket', planItem: { file, itemText: 'item' } }) as StartRequest;
const start = request();
const specs = () => asked('launch-session').map(([one]) => one as Record<string, any>);
let said: ReturnType<typeof alerts>;

beforeEach(() => {
  newDesktop();
  newerDesktop();
  mockForm = null;
  mockProject = project;
  mockOpen.mockClear();
  Object.assign(desktop.answers, {
    'get-agent-defaults': () => ({ project: 'a1', tracks: { t1: 'a2' } }),
    'get-project-tree': () => ({ projects: [project] }),
    'get-effective-settings': () => ({ claudeConfigDir: '/demo/claude-folder' }),
    'get-harnesses': () => [{ id: 'codex', label: 'Codex', enabled: true }],
    'launch-session': () => ({ sessionId: 's9' }),
  });
  said = alerts();
});
afterEach(async () => {
  await unmountAll();
  jest.restoreAllMocks();
});

const open = () => show(<StartSheet project={project} start={start} onClose={() => {}} />);

describe('the agent of the Start sheet on a newer computer', () => {
  it('shows "Runs with" of the agent shown, and says a track keeps its own folder', async () => {
    const screen = await open();
    expect(shows(screen, 'Runs with')).toBe(true);
    expect(mockForm!.values.claudeConfigDir).toBe('/demo/claude-agent');
    expect(shows(screen, 'A track with its own folder keeps that folder’s settings where the agent sets none.')).toBe(true);
  });

  it("starts a track's own agent only after what it runs with was shown", async () => {
    const screen = await open();
    expect(shows(screen, 'hint: see what it runs with first')).toBe(true);
    await tap(screen, 'Night triage in Checkout');
    expect(specs()).toEqual([]);
    expect(asked('check-agent-start')).toEqual([]);
    expect(shows(screen, 'sheet: Start a session on “Fix the basket”')).toBe(true);
    expect(shows(screen, 'hint: see what it runs with first')).toBe(false);
    await tap(screen, 'Night triage in Checkout');
    expect(specs()).toHaveLength(1);
    expect(specs()[0]).toMatchObject({ trackId: 't1', options: { agentProfileId: 'a2' } });
  });

  it('keeps a row shut until what its agent runs with is read', async () => {
    const wait = later();
    desktop.answers['get-agent-profile'] = () => wait.promise;
    const screen = await open();
    expect(await press(screen, 'Reviewer in Fernwood Shop')).toBe(false);
    await wait.give({ cli: 'claude', model: '', effort: '', permissions: {}, claudeConfigDir: '' });
    await tap(screen, 'Reviewer in Fernwood Shop');
    expect(specs()).toHaveLength(1);
  });

  it('sends what was changed by hand, and checks the account it names', async () => {
    const screen = await open();
    await act(async () => mockForm!.onChange({ ...mockForm!.values, model: 'sonnet', claudeConfigDir: '/demo/claude-picked' }));
    await settle();
    await tap(screen, 'Reviewer in Search');
    expect(asked('check-agent-start')[0][0]).toMatchObject({ profileId: 'a1', claudeConfigDir: '/demo/claude-picked' });
    expect(specs()[0].options).toEqual({ agentProfileId: 'a1', model: 'sonnet', claudeConfigDir: '/demo/claude-picked', agentOverrides: { model: 'sonnet', claudeConfigDir: '/demo/claude-picked' } });
  });

  it("asks the folder's account when nothing was changed, and starts nothing on a Cancel", async () => {
    desktop.answers['check-agent-start'] = () => ({ ok: true, cli: 'claude', billing: 'unknown', problems: [{ level: 'warn', code: 'w', text: 'Quota low' }], notes: [] });
    const screen = await open();
    await tap(screen, 'Reviewer in Fernwood Shop');
    expect(asked('check-agent-start')[0][0]).toMatchObject({ claudeConfigDir: '/demo/claude-folder' });
    await said.answer('Cancel');
    expect(specs()).toEqual([]);
  });

  it('drops the changes of one agent when another is picked', async () => {
    const screen = await open();
    await act(async () => mockForm!.onChange({ ...mockForm!.values, model: 'sonnet' }));
    await settle();
    await tap(screen, 'Night triage');
    await tap(screen, 'Night triage in Fernwood Shop');
    expect(specs()[0].options).toEqual({ agentProfileId: 'a2' });
  });

  it('starts the CLI alone once None is picked, with no "Runs with"', async () => {
    const screen = await open();
    await tap(screen, 'None');
    expect(shows(screen, 'Runs with')).toBe(false);
    await tap(screen, 'Codex in Fernwood Shop');
    expect(specs()[0]).toMatchObject({ runtime: 'codex' });
    expect(specs()[0]).not.toHaveProperty('options');
  });
});

describe('"Start a session" on an issue or a merge request', () => {
  function Page({ file }: { file: string }) {
    const item = useStartOnItem('p');
    return (
      <>
        {item.start ? <Opener onPress={() => item.start!(request(file))} /> : null}
        {item.sheet}
      </>
    );
  }
  const { Pressable, Text } = jest.requireActual<typeof import('react-native')>('react-native');
  const Opener = ({ onPress }: { onPress: () => void }) => (
    <Pressable onPress={onPress}>
      <Text>Start a session</Text>
    </Pressable>
  );

  it.each(['launch-session', 'create-agent-profile'])('has no button on a computer without %s, and reads nothing', async (method) => {
    desktop.methods.add('launch-session');
    desktop.methods.delete(method);
    const screen = await show(<Page file="issues" />);
    expect(shows(screen, 'Start a session')).toBe(false);
    expect(asked('get-agent-defaults')).toEqual([]);
  });

  it.each(['issues', 'gitlab-issues', 'gitlab-mrs'])('starts on %s with its item, with no hand over for the night', async (file) => {
    for (const method of ['launch-session', 'hand-over-tonight']) desktop.methods.add(method);
    const screen = await show(<Page file={file} />);
    expect(asked('get-agent-defaults')).toEqual([]);
    await tap(screen, 'Start a session');
    expect(shows(screen, `${AWAY_WORDS.handOver}…`)).toBe(false);
    await tap(screen, 'Reviewer in Fernwood Shop');
    expect(specs()[0]).toMatchObject({ planItem: { file, itemText: 'item' }, initialPrompt: 'Fix the basket' });
    expect(shows(screen, 'sheet: Start a session on “Fix the basket”')).toBe(false);
  });

  it.each(['plan', 'todos'])('does offer the night for %s', async (file) => {
    for (const method of ['launch-session', 'hand-over-tonight']) desktop.methods.add(method);
    const screen = await show(<Page file={file} />);
    await tap(screen, 'Start a session');
    expect(shows(screen, `${AWAY_WORDS.handOver}…`)).toBe(true);
  });

  it('closes the sheet with nothing started, and opens it again', async () => {
    desktop.methods.add('launch-session');
    const screen = await show(<Page file="issues" />);
    await tap(screen, 'Start a session');
    await tap(screen, 'Close sheet');
    expect(shows(screen, 'sheet: Start a session on “Fix the basket”')).toBe(false);
    await tap(screen, 'Start a session');
    expect(shows(screen, 'sheet: Start a session on “Fix the basket”')).toBe(true);
    expect(specs()).toEqual([]);
  });

  it('draws no sheet until the project is read', async () => {
    desktop.methods.add('launch-session');
    mockProject = undefined;
    const screen = await show(<Page file="issues" />);
    await tap(screen, 'Start a session');
    expect(shows(screen, 'sheet: Start a session on “Fix the basket”')).toBe(false);
  });
});
