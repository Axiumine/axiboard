// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { act } from 'react';

import { pressLabel, pressText, textsOf } from '@/activity/testing/press';
import { useAgentRead } from '@/agents/api';
import { asked, newDesktop, settle, show, unmountAll } from '@/agents/testing/desktop';
import { computer, fire, later, profile, propsOf, resetNav, row, type Screen, tapTwice, type, watchAlerts } from '@/agents/testing/roster-words';
import { SettingsTab } from '@/components/agents/roster/SettingsTab';
import type { AgentProfile, AgentProfileRow } from '@axiboard/shared/agent-profile';

jest.mock('react-native-keyboard-controller', () => jest.requireActual('react-native-keyboard-controller/jest'));
jest.mock('@/layout/bottomInset', () => ({ useWindowInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }));
jest.mock('@expo/vector-icons/Ionicons', () => ({ __esModule: true, default: () => null }));
jest.mock('@/store/connection', () => jest.requireActual<typeof import('@/agents/testing/desktop')>('@/agents/testing/desktop').connection);
jest.mock('@/components/agents/away/WeeklyLimit', () => ({ WeeklyLimit: () => null }));

/** What the computer has of the agent, changed by what is saved. */
let mockAgent: AgentProfile;
const editable = (over: Partial<AgentProfile> = {}, methods: Record<string, (params: any[]) => unknown> = {}) => {
  mockAgent = profile(over);
  computer({
    'get-agent-profile': () => mockAgent,
    'update-agent-profile': ([, change]) => (mockAgent = { ...mockAgent, ...(change as object) }),
    'check-agent-start': () => ({ ok: true, cli: mockAgent.cli, billing: 'subscription', problems: [], notes: [] }),
    'get-claude-accounts': () => ({ accounts: [{ id: '/work', label: 'Work' }] }),
    'get-codex-models': () => [{ slug: 'gpt-next' }],
    'get-agent-tool-sets': () => [{ group: 'plan', tools: [{ name: 'read_plan', what: 'Reads the plan' }] }],
    ...methods,
  });
};

/** The tab as the page shows it: of the profile as it is read. */
let mockRow: AgentProfileRow | undefined;
function Page() {
  const { data } = useAgentRead('get-agent-profile', ['a1']);
  return data ? <SettingsTab profile={data} row={mockRow} reload={() => {}} /> : null;
}

const writes = () => asked('update-agent-profile').map((params) => params[1]);
const open = async () => show(<Page />);
const pick = async (screen: Screen, row: string, choice: string) => {
  await pressLabel(screen, row);
  await pressText(screen, choice);
  await settle();
};

beforeEach(() => {
  newDesktop();
  resetNav();
  mockRow = undefined;
});
afterEach(async () => {
  await unmountAll();
  jest.restoreAllMocks();
});

describe('the texts of the settings', () => {
  it('are saved when the field is left, only when changed', async () => {
    editable();
    const screen = await open();
    await fire(screen, 'Name', 'onBlur');
    await type(screen, 'Name', 'Reviewer');
    await fire(screen, 'Name', 'onBlur');
    expect(writes()).toEqual([]);
    await type(screen, 'Name', 'Second reader');
    await fire(screen, 'Name', 'onSubmitEditing');
    await type(screen, 'What it is for', 'Reads again');
    await fire(screen, 'What it is for', 'onBlur');
    expect(writes()).toEqual([{ name: 'Second reader' }, { role: 'Reads again' }]);
    expect(propsOf(screen, 'Name', 'onChangeText')!.value).toBe('Second reader');
  });

  it('are saved when the screen is left', async () => {
    editable();
    const screen = await open();
    await type(screen, 'Model', 'opus');
    await act(async () => screen.unmount());
    await settle();
    expect(writes()).toEqual([{ model: 'opus' }]);
  });

  // A Claude model typed and not yet saved landed on Codex.
  it('go before a choice made in the same tab, and are not sent again', async () => {
    editable();
    const screen = await open();
    await type(screen, 'Model', 'opus-next');
    await pressText(screen, 'Codex');
    await settle();
    expect(writes()).toEqual([{ model: 'opus-next' }, { cli: 'codex' }]);
    await act(async () => screen.unmount());
    await settle();
    expect(writes()).toHaveLength(2);
  });

  it('that are refused stay, with why, and leaving does not send them again', async () => {
    editable({}, { 'update-agent-profile': () => ({ error: 'Invalid model' }) });
    const screen = await open();
    await type(screen, 'Model', '-x');
    await fire(screen, 'Model', 'onBlur');
    expect(textsOf(screen)).toContain('Invalid model');
    expect(propsOf(screen, 'Model', 'onChangeText')!.value).toBe('-x');
    await act(async () => screen.unmount());
    await settle();
    expect(writes()).toHaveLength(1);
  });

  it('are sent again after a refusal once typed again', async () => {
    editable({}, { 'update-agent-profile': () => ({ error: 'No.' }) });
    const screen = await open();
    await type(screen, 'Name', 'Again');
    await fire(screen, 'Name', 'onBlur');
    await type(screen, 'Name', 'Again and more');
    await act(async () => screen.unmount());
    await settle();
    expect(writes()).toEqual([{ name: 'Again' }, { name: 'Again and more' }]);
  });

  it('that fail after the screen was left are told in an alert', async () => {
    const alerts = watchAlerts();
    const answer = later();
    editable({}, { 'update-agent-profile': () => answer.promise });
    const screen = await open();
    await type(screen, 'Name', 'Late');
    await act(async () => screen.unmount());
    await act(async () => answer.fail(new Error('Connection lost')));
    await settle();
    expect(alerts.last()).toEqual(['Name was not saved', 'Connection lost']);
  });
});

describe('the choices of the settings', () => {
  it('save one field each: CLI, account, model, effort, look and switches', async () => {
    editable();
    const screen = await open();
    await pressText(screen, 'Claude Code');
    await pick(screen, 'Account: Automatic', 'Work');
    await pick(screen, 'Account: Work', 'Work');
    await pressText(screen, 'sonnet');
    await settle();
    await pressText(screen, 'sonnet');
    await pick(screen, 'Effort: Default', 'High');
    await pick(screen, 'Effort: High', 'High');
    await pressLabel(screen, 'gear');
    await settle();
    await pressLabel(screen, 'Other sessions can ask it');
    await settle();
    await pressLabel(screen, 'Its sessions can propose');
    await settle();
    expect(writes()).toEqual([{ claudeConfigDir: '/work' }, { model: 'sonnet' }, { effort: 'high' }, { icon: 'gear' }, { callable: false }, { proposes: true }]);
  });

  it('keep a folder the computer forgot in the accounts, not shown as Automatic', async () => {
    editable({ claudeConfigDir: '/gone' });
    expect(propsOf(await open(), 'Account: /gone (not known)')).toBeDefined();
  });

  it('say how a session would be paid, asked with no project and no folder', async () => {
    editable();
    const screen = await open();
    expect(textsOf(screen)).toContain('subscription');
    expect(asked('check-agent-start')[0]).toEqual([{ profileId: 'a1', projectId: null, projectPath: '' }]);
  });

  it('save permissions as the closed list, and drop one set back to the folder’s', async () => {
    editable();
    const screen = await open();
    await pick(screen, 'Permissions: Same as the folder', 'Bypass');
    expect(textsOf(screen)).toContain('Runs everything without asking');
    await pick(screen, 'Permissions: Bypass', 'Same as the folder');
    expect(writes()).toEqual([{ permissions: { permissionMode: 'bypassPermissions' } }, { permissions: {} }]);
  });

  it('have Codex’s sandbox, approval and bypass, its models and no Claude account', async () => {
    editable({ cli: 'codex' });
    const screen = await open();
    expect(textsOf(screen)).toEqual(expect.arrayContaining(['Codex login', 'gpt-next']));
    expect(propsOf(screen, 'Account: Automatic')).toBeUndefined();
    await pick(screen, 'Sandbox: Same as the folder', 'Full Access');
    await pick(screen, 'Approval: Same as the folder', 'Never');
    await pick(screen, 'Bypass approvals and sandbox: Same as the folder', 'On');
    expect(writes().at(-1)).toEqual({ permissions: { codexSandbox: 'danger-full-access', codexApproval: 'never', dangerouslySkipPermissions: true } });
  });

  it('take a typed effort for OpenCode, with no models to pick', async () => {
    editable({ cli: 'opencode' });
    const screen = await open();
    expect(textsOf(screen)).toContain('OpenCode login');
    expect(textsOf(screen)).not.toContain('gpt-next');
    await type(screen, 'Effort', 'thinking');
    await fire(screen, 'Effort', 'onBlur');
    expect(writes()).toEqual([{ effort: 'thinking' }]);
    expect(asked('get-codex-models')).toEqual([]);
  });

  it('switch a part of Axiboard off and on again, all on being null', async () => {
    editable();
    const screen = await open();
    await pressLabel(screen, 'Devices');
    await settle();
    expect(writes()[0]).toEqual({ toolGroups: ['read', 'plan', 'sessions', 'projects', 'screen'] });
    await pressLabel(screen, 'Devices');
    await settle();
    expect(writes()[1]).toEqual({ toolGroups: null });
  });

  it('list the tools of a part when opened, and say why they could not be read', async () => {
    editable();
    let screen = await open();
    expect(textsOf(screen)).not.toContain('read_plan');
    await pressText(screen, 'Reading and changing the plan and the todos of projects.');
    expect(textsOf(screen)).toContain('read_plan');
    newDesktop();
    editable({}, { 'get-agent-tool-sets': () => ({ error: 'No tools.' }) });
    screen = await open();
    expect(textsOf(screen)).toContain('No tools.');
  });

  // Two quick changes of permissions or tools overwrote each other.
  it('take one at a time, until the agent has been read again', async () => {
    const reread = later<AgentProfile>();
    let reads = 0;
    editable({}, { 'get-agent-profile': () => (reads++ ? reread.promise : mockAgent) });
    const screen = await open();
    await pressLabel(screen, 'Devices');
    await settle();
    await pressLabel(screen, 'Screen');
    await pressLabel(screen, 'Other sessions can ask it');
    await pressText(screen, 'Codex');
    await settle();
    expect(writes()).toHaveLength(1);
    expect(propsOf(screen, 'Permissions: Same as the folder')!.disabled).toBe(true);
    await act(async () => reread.give(mockAgent));
    await settle();
    await pressLabel(screen, 'Screen');
    await settle();
    expect(writes()[1]).toEqual({ toolGroups: ['read', 'plan', 'sessions', 'projects'] });
  });

  it('send one of two taps made before the screen is drawn again', async () => {
    editable();
    const screen = await open();
    await tapTwice(screen, 'Devices');
    expect(writes()).toHaveLength(1);
  });

  it('say a refusal and can be made again', async () => {
    const alerts = watchAlerts();
    editable({}, { 'update-agent-profile': () => ({ error: 'Not allowed.' }) });
    const screen = await open();
    await pressText(screen, 'Codex');
    await settle();
    expect(alerts.last()).toEqual(['That did not work', 'Not allowed.']);
    await pressText(screen, 'Codex');
    await settle();
    expect(writes()).toHaveLength(2);
  });
});

describe('the reset of an agent', () => {
  const resets = () => asked('reset-agent-profile');

  it('asks twice, and only a yes to both resets it', async () => {
    editable({ catalogId: 'debugger' }, { 'reset-agent-profile': () => mockAgent });
    const alerts = watchAlerts();
    const screen = await open();
    expect(textsOf(screen)).toContain('It goes back to how the catalog has it, with no memory.');
    await pressText(screen, 'Reset…');
    expect(alerts.last()[0]).toContain('Reset the agent');
    expect(alerts.last()[1]).toContain('every change to its instructions');
    await alerts.press('Continue…');
    expect(alerts.last()[0]).toBe('Are you sure?');
    expect(resets()).toEqual([]);
    await alerts.press('Reset now');
    await settle();
    expect(resets()).toEqual([['a1']]);
    expect(alerts.last()[0]).toBe('Done: it is as new.');
  });

  it('says of the user’s own agent what stays, and tells a refusal', async () => {
    editable({}, { 'reset-agent-profile': () => ({ error: 'It has a session open.' }) });
    const alerts = watchAlerts();
    const screen = await open();
    expect(textsOf(screen)).toContain('It forgets its memory and its past sessions. Its instructions, skills, actions, trials and settings stay.');
    await pressText(screen, 'Reset…');
    await alerts.press('Continue…');
    await alerts.press('Reset now');
    await settle();
    expect(alerts.last()).toEqual(['That did not work', 'It has a session open.']);
  });

  it('comes after a text still being typed, which is not written over it', async () => {
    editable({ catalogId: 'debugger' }, { 'reset-agent-profile': () => (mockAgent = profile({ catalogId: 'debugger' })) });
    const alerts = watchAlerts();
    const screen = await open();
    await type(screen, 'Name', 'Half a na');
    await pressText(screen, 'Reset…');
    await settle();
    expect(writes()).toEqual([{ name: 'Half a na' }]);
    await alerts.press('Continue…');
    await alerts.press('Reset now');
    await settle();
    await act(async () => screen.unmount());
    await settle();
    expect(writes()).toHaveLength(1);
  });

  it('is off while a session of it is open, and not there with an older desktop', async () => {
    editable({}, { 'reset-agent-profile': () => mockAgent });
    mockRow = row({ figures: { running: 1 } });
    const screen = await open();
    expect(textsOf(screen)).toContain('Close its open sessions first.');
    expect(propsOf(screen, 'Reset…')!.disabled).toBe(true);
    await unmountAll();
    editable();
    expect(textsOf(await open())).not.toContain('Reset…');
  });
});
