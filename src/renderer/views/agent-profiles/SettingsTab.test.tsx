// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The settings of an agent: each field saves what was changed and only that, a refused value goes back to the saved one,
// and what depends on the CLI (account, models, effort, permissions) follows it.
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import type { MockInstance } from 'vitest';

vi.mock('../unattended/WeeklyLimit', () => ({ WeeklyLimit: () => null }));
vi.mock('./agents-page', () => ({ openAgentPage: vi.fn(), pickAgent: vi.fn() }));
vi.mock('./ImportDialog', () => ({ openImportDialog: vi.fn() }));

import { agent, agentRow, fakeApi, type FakeApi } from '../../../../testing/agent-page-kit';
import { must } from '../../../../testing/must';
import { claudeAccounts } from '../../state/claude-accounts';
import { TOOL_GROUPS } from '../../../common/agent-tool-groups';
import { drafts, setDraft } from './instructions-draft';
import { SettingsTab } from './SettingsTab';
import { partly } from '../../../../testing/stand-in';
import type { ClaudeAccount } from '../../state/claude-accounts';

let page: FakeApi;
let alert: MockInstance;

beforeEach(() => {
  page = fakeApi();
  alert = vi.spyOn(window, 'alert').mockImplementation(() => {});
  claudeAccounts.set([]);
  must(page.api.updateAgentProfile).mockResolvedValue(agent());
});

afterEach(() => {
  cleanup();
});

async function show(over: Parameters<typeof agent>[0] = {}, row?: ReturnType<typeof agentRow>) {
  const view = render(<SettingsTab profile={agent(over)} row={row} reload={vi.fn()} />);
  await act(async () => {});
  return view;
}

const changes = (): unknown[] => must(page.api.updateAgentProfile).mock.calls.map((call) => call[1]);
const field = (label: string) => screen.getByLabelText<HTMLInputElement & HTMLSelectElement>(label, { exact: true });
const choose = async (label: string, value: string): Promise<void> => {
  await act(() => {
    fireEvent.change(field(label), { target: { value } });
    return Promise.resolve();
  });
};
const write = async (label: string, value: string, how: 'blur' | 'Enter' | 'Tab' = 'blur'): Promise<void> => {
  await act(() => {
    const input = field(label);
    fireEvent.change(input, { target: { value } });
    if (how === 'blur') fireEvent.blur(input);
    else fireEvent.keyDown(input, { key: how });
    return Promise.resolve();
  });
};
const press = async (element: Element): Promise<void> => {
  await act(() => {
    fireEvent.click(element);
    return Promise.resolve();
  });
};
const options = (label: string): string[] => [...field(label).options].map((option) => option.text);

test('a text is saved when left or on Enter, only when it changed', async () => {
  await show();
  await write('Name', 'Reviewer');
  await write('Name', 'Critic', 'Tab');
  expect(changes()).toEqual([]);
  await write('Name', 'Critic');
  await write('What it is for', 'Finds bugs', 'Enter');
  expect(changes()).toEqual([{ name: 'Critic' }, { role: 'Finds bugs' }]);
  // Saved: what was typed stays until the profile is read again.
  expect(field('Name').value).toBe('Critic');
});

test('a refused name is told and the saved one is shown again', async () => {
  must(page.api.updateAgentProfile).mockResolvedValue({ error: 'That name is taken.' });
  await show();
  await write('Name', 'Writer');
  expect(alert).toHaveBeenCalledWith('That name is taken.');
  expect(field('Name').value).toBe('Reviewer');
});

test('a value changed elsewhere replaces what the field shows', async () => {
  const view = await show();
  view.rerender(<SettingsTab profile={agent({ name: 'New name' })} row={undefined} reload={vi.fn()} />);
  expect(field('Name').value).toBe('New name');
});

test('the icon and color are picked and saved', async () => {
  await show();
  await press(screen.getByRole('button', { name: 'clock' }));
  await press(screen.getByRole('button', { name: 'gray' }));
  expect(changes()).toEqual([{ icon: 'clock' }, { color: 'gray' }]);
});

test('picking another CLI saves it; picking the same one does nothing', async () => {
  await show();
  await press(screen.getByRole('radio', { name: /Claude Code/ }));
  await press(screen.getByRole('radio', { name: /Codex/ }));
  expect(changes()).toEqual([{ cli: 'codex' }]);
});

test('a Claude agent picks an account, keeps one that is gone visible, and says how it is paid', async () => {
  must(page.api.getClaudeAccounts).mockResolvedValue({ accounts: [{ id: '/acc/work', label: 'work' }] });
  must(page.api.checkAgentStart).mockResolvedValue({ ok: true, problems: [], notes: [], billing: 'usage' });
  await show({ claudeConfigDir: '/acc/old', model: '' });
  expect(options('Account')).toEqual(['Automatic', 'work', '/acc/old (not known)']);
  expect(screen.getByText('pay per use')).toBeInTheDocument();
  await choose('Account', '/acc/work');
  expect(changes()).toEqual([{ claudeConfigDir: '/acc/work' }]);
  expect(page.api.checkAgentStart).toHaveBeenCalledWith({ profileId: 'a1', projectId: null, projectPath: '' });
});

test('an account that is known is listed once', async () => {
  claudeAccounts.set([partly<ClaudeAccount>({ id: '/acc/work', label: 'work' })]);
  must(page.api.getClaudeAccounts).mockResolvedValue({ accounts: [{ id: '/acc/work', label: 'work' }] });
  await show({ claudeConfigDir: '/acc/work' });
  expect(options('Account')).toEqual(['Automatic', 'work']);
});

test.each([
  ['refused', () => Promise.resolve({ error: 'no' })],
  ['failed', () => Promise.reject(new Error('no'))],
])('when the billing check is %s no payment is claimed', async (_, answer) => {
  must(page.api.checkAgentStart).mockImplementation(answer);
  await show();
  expect(screen.queryByText(/subscription|pay per use|not known/)).toBeNull();
});

test('a billing answer that comes after the agent changed is dropped', async () => {
  const answers: ((value: unknown) => void)[] = [];
  must(page.api.checkAgentStart).mockImplementation(() => new Promise((resolve) => answers.push(resolve)));
  const view = await show();
  view.rerender(<SettingsTab profile={agent({ claudeConfigDir: '/acc' })} row={undefined} reload={vi.fn()} />);
  await act(() => {
    must(answers[1])({ billing: 'unknown' });
    must(answers[0])({ billing: 'subscription' });
    return Promise.resolve();
  });
  expect(screen.getByText('not known')).toBeInTheDocument();
  expect(screen.queryByText('subscription')).toBeNull();
});

test.each([
  ['codex', 'Codex login', 'Axiboard uses one Codex login: the one you already have.'],
  ['opencode', 'OpenCode login', 'The providers you added to OpenCode.'],
] as const)('a %s agent has its login and no account to pick', async (cli, login, text) => {
  await show({ cli, permissions: {} });
  expect(screen.getByText(login)).toBeInTheDocument();
  expect(screen.getAllByText(text).length).toBeGreaterThan(0);
  expect(screen.queryByLabelText('Account')).toBeNull();
});

const suggestions = (label: string): string[] => [...document.querySelectorAll<HTMLOptionElement>(`#${CSS.escape(must(field(label).getAttribute('list')))} option`)].map((option) => option.value);

test('a Claude model is suggested but any can be written, and the effort is one of its own', async () => {
  await show();
  expect(suggestions('Model')).toEqual(['fable', 'opus', 'sonnet']);
  await write('Model', 'claude-next');
  await choose('Effort', 'high');
  expect(changes()).toEqual([{ model: 'claude-next' }, { effort: 'high' }]);
});

test('a Codex agent is suggested the models Codex has; none when they cannot be read', async () => {
  must(page.api.getCodexModels).mockResolvedValueOnce([{ slug: 'gpt-a' }, { slug: 'gpt-b' }]);
  const view = await show({ cli: 'codex' });
  expect(suggestions('Model')).toEqual(['gpt-a', 'gpt-b']);
  await choose('Effort', 'low');
  expect(changes()).toEqual([{ effort: 'low' }]);
  view.unmount();
  must(page.api.getCodexModels).mockRejectedValue(new Error('no codex'));
  await show({ cli: 'codex' });
  expect(field('Model')).not.toHaveAttribute('list');
});

test('an OpenCode effort is free text', async () => {
  await show({ cli: 'opencode' });
  await write('Effort', 'max');
  expect(changes()).toEqual([{ effort: 'max' }]);
});

test.each([
  ['claude', ['Permissions']],
  ['codex', ['Sandbox', 'Approval', 'Bypass approvals and sandbox']],
  ['opencode', ['Auto-approve permissions']],
] as const)('a %s agent has the permissions of its CLI, as the folder by default', async (cli, labels) => {
  await show({ cli });
  for (const label of labels) expect(field(label).selectedOptions[0]?.text).toBe('Same as the folder');
});

test('a permission is saved as the value of the choice, null included, and "as the folder" removes its key', async () => {
  await show({ permissions: { permissionMode: 'plan' } });
  expect(field('Permissions').value).toBe('"plan"');
  await choose('Permissions', '');
  await choose('Permissions', 'null');
  expect(changes()).toEqual([{ permissions: {} }, { permissions: { permissionMode: null } }]);
});

test('a permission of one field keeps the others', async () => {
  await show({ cli: 'codex', permissions: { codexSandbox: 'read-only' } });
  await choose('Bypass approvals and sandbox', 'true');
  expect(changes()).toEqual([{ permissions: { codexSandbox: 'read-only', dangerouslySkipPermissions: true } }]);
});

test('other sessions can ask it, and its sessions can propose, each saved as switched', async () => {
  await show({ callable: false, proposes: true });
  await press(field('Other sessions can ask it'));
  await press(field('Its sessions can propose'));
  expect(changes()).toEqual([{ callable: true }, { proposes: false }]);
});

const group = (name: keyof typeof TOOL_GROUPS): HTMLElement => screen.getByRole('button', { name: TOOL_GROUPS[name].label });

test('turning a part of Axiboard off saves the others; turning the last one on again saves "all"', async () => {
  const view = await show({ toolGroups: null });
  expect(group('devices')).toHaveAttribute('aria-pressed', 'true');
  await press(group('devices'));
  expect(changes()).toEqual([{ toolGroups: ['read', 'plan', 'sessions', 'projects', 'screen'] }]);
  view.rerender(<SettingsTab profile={agent({ toolGroups: ['read', 'plan', 'sessions', 'projects', 'screen'] })} row={undefined} reload={vi.fn()} />);
  expect(group('devices')).toHaveAttribute('aria-pressed', 'false');
  await press(group('devices'));
  expect(changes().at(-1)).toEqual({ toolGroups: null });
  await press(group('read'));
  expect(changes().at(-1)).toEqual({ toolGroups: ['plan', 'sessions', 'projects', 'screen'] });
});

test('each part lists the tools it has', async () => {
  must(page.api.getAgentToolSets).mockResolvedValue([{ group: 'plan', tools: [{ name: 'read_plan', what: 'Reads it' }] }]);
  await show();
  expect(document.querySelector('.agp-toolset')).toHaveTextContent(`${TOOL_GROUPS.plan.label} ${TOOL_GROUPS.plan.what}read_plan Reads it`);
});

const dialog = () => document.querySelector('.gg-dialog');
const pressIn = (selector: string): Promise<void> => press(must(dialog()?.querySelector(selector)));
const YES = '.gg-dialog-primary';

test('a reset asks twice, and a no to either changes nothing', async () => {
  await show({ catalogId: 'debugger' });
  expect(screen.getByText('It goes back to how the catalog has it, with no memory.')).toBeTruthy();
  await press(screen.getByText('Reset…'));
  expect(dialog()?.textContent).toContain('Reset the agent "Reviewer"?');
  expect(dialog()?.textContent).toContain('every change to its instructions, skills and settings');
  await pressIn('.gg-dialog-cancel');
  expect(dialog()).toBeNull();
  await press(screen.getByText('Reset…'));
  await pressIn(YES);
  expect(dialog()?.textContent).toContain('Are you sure?');
  expect(document.querySelectorAll('.gg-dialog')).toHaveLength(1);
  await pressIn('.gg-dialog-cancel');
  expect(page.api.resetAgentProfile).not.toHaveBeenCalled();
  expect(screen.getByRole('status').textContent).toBe('');
});

test('a yes to both resets it, gives up the text being written and says so', async () => {
  must(page.api.resetAgentProfile).mockResolvedValue(agent());
  setDraft('a1', 'typed', 'saved');
  await show();
  expect(screen.getByText('It forgets its memory and its past sessions. Its instructions, skills, actions, trials and settings stay.')).toBeTruthy();
  await press(screen.getByText('Reset…'));
  expect(dialog()?.textContent).toContain('stay as they are');
  await pressIn(YES);
  await pressIn(YES);
  expect(must(page.api.resetAgentProfile).mock.calls).toEqual([['a1']]);
  expect(drafts.get().size).toBe(0);
  expect(screen.getByRole('status').textContent).toBe('Done: it is as new.');
});

test('one the catalog has no more is told as the user’s own', async () => {
  await show({ catalogId: 'gone' }, { ...agentRow(), catalogGone: true });
  expect(screen.getByText(/^It forgets its memory/)).toBeTruthy();
  await press(screen.getByText('Reset…'));
  expect(dialog()?.textContent).toContain('stay as they are');
  await pressIn('.gg-dialog-cancel');
});

test('a key held down answers one question, not both', async () => {
  await show();
  await press(screen.getByText('Reset…'));
  const enter = (repeat: boolean) =>
    act(() => {
      fireEvent.keyDown(document, { key: 'Enter', metaKey: true, repeat });
      return Promise.resolve();
    });
  await enter(false);
  expect(dialog()?.textContent).toContain('Are you sure?');
  await enter(true);
  expect(dialog()?.textContent).toContain('Are you sure?');
  expect(page.api.resetAgentProfile).not.toHaveBeenCalled();
  await pressIn('.gg-dialog-cancel');
});

test('Enter is no yes: one held down cannot answer both questions', async () => {
  await show();
  await press(screen.getByText('Reset…'));
  await act(() => {
    fireEvent.keyDown(document, { key: 'Enter' });
    return Promise.resolve();
  });
  expect(dialog()?.textContent).toContain('Reset the agent');
  expect(document.activeElement?.className).toContain('gg-dialog-cancel');
  await pressIn('.gg-dialog-cancel');
});

test('a reset that is refused is told, and one with a session open cannot be asked', async () => {
  must(page.api.resetAgentProfile).mockResolvedValue({ error: 'It has a session open.' });
  const view = await show();
  await press(screen.getByText('Reset…'));
  await pressIn(YES);
  await pressIn(YES);
  expect(alert).toHaveBeenCalledWith('It has a session open.');
  expect(screen.getByRole('status').textContent).toBe('');
  view.unmount();
  const row = agentRow();
  await show({}, { ...row, figures: { ...row.figures, running: 1 } });
  expect(screen.getByText<HTMLButtonElement>('Reset…').disabled).toBe(true);
  expect(screen.getByRole('status').textContent).toBe('Close its open sessions first.');
});
