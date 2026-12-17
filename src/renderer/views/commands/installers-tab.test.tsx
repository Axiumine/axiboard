// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Installers tab of the Commands palette as the user sees it: the list and
// the details, what Insert, Run and Run in background do to the session, the
// categories, and the form to add or change an entry. The main process is a
// fake one that keeps the list and tells every change, as installers/ipc.ts does.
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import type { Installer, InstallerFields } from '../../../common/installers/model';
import { DEFAULT_SETTINGS } from '../../../common/installers/prompt';
import type { InstallerRun, InstallersState } from '../../../common/installers/state';
import { CommandPaletteHooked } from './CommandPalette';
import { CommandPaletteController } from './controller';
import type { PaletteHost, Session } from './controller';

const CATALOG = {
  cli: 'claude', target: 'agent', version: { session: '2.1.0' }, docs: { origin: 'bundled' }, notes: ['A note about the commands.'],
  entries: [
    { id: 'claude:slash:compact', cli: 'claude', kind: 'slash', command: '/compact', name: 'compact', description: 'Summarize', source: 'official-docs' },
    { id: 'claude:shortcut:ctrl-r', cli: 'claude', kind: 'shortcut', command: 'Ctrl+R', name: 'Ctrl+R', description: 'Search history', source: 'official-docs' },
  ],
};
const POWERS: Installer = { id: 'd1', origin: 'default', url: 'https://github.com/obra/superpowers', description: 'Skills for agents.\nMany of them.', category: 'Workflow' };
const DESIGN: Installer = { id: 'd2', origin: 'changed', url: 'https://github.com/pbakaus/impeccable', description: 'Design commands.', category: 'Design' };
const MINE: Installer = { id: 'm1', origin: 'own', url: 'https://example.com/tool', description: 'My tool.', category: 'Workflow' };
const RUN: InstallerRun = { status: 'running', cli: 'claude', folder: '/work/shop', summary: '', startedAt: Date.UTC(2026, 11, 16, 12, 5), endedAt: null };

let state: InstallersState;
let sent: [string, string][];
let listeners: Set<(state: InstallersState) => void>;
let controller: CommandPaletteController;
let session: Session & { projectPath?: string };
const attention = new Set<string>();
const busy = new Map<string, boolean>();
const focused = vi.fn();

const tell = (changes: Partial<InstallersState>): void => {
  state = { ...state, ...changes };
  for (const listener of listeners) listener(state);
};
const put = (entry: Installer): void => {
  const known = state.installers.some(({ id }) => id === entry.id);
  tell({ installers: known ? state.installers.map(old => (old.id === entry.id ? entry : old)) : [...state.installers, entry] });
};
const api = {
  getCommandCatalogClis: () => Promise.resolve(['claude', 'codex']),
  getCommandCatalog: vi.fn((_id: string, { cli, runtime }: { cli?: string; runtime: string }) => Promise.resolve(
    runtime === 'terminal' ? { ...CATALOG, cli: cli ?? 'claude', target: 'terminal' } : CATALOG)),
  sendInput: (id: string, text: string) => { sent.push([id, text]); },
  writeClipboard: vi.fn(() => Promise.resolve()),
  openExternal: vi.fn(),
  openCommandsWindow: vi.fn(),
  getInstallers: vi.fn(() => Promise.resolve(state)),
  saveInstaller: vi.fn((id: string | null, fields: InstallerFields) => {
    if (fields.url === '') return Promise.resolve({ ok: false, error: 'Write the link of the tool.' });
    put({ id: id ?? 'm9', origin: 'own', ...fields });
    return Promise.resolve({ ok: true, id: id ?? 'm9' });
  }),
  deleteInstaller: vi.fn((id: string) => { tell({ installers: state.installers.filter(entry => entry.id !== id) }); return Promise.resolve({ ok: true }); }),
  runInstaller: vi.fn((id: string): Promise<{ ok: boolean; error?: string }> => { tell({ runs: { [id]: { ...RUN, status: 'waiting' } } }); return Promise.resolve({ ok: true }); }),
  cancelInstaller: vi.fn((id: string) => { tell({ runs: { [id]: { ...RUN, status: 'cancelled', endedAt: RUN.startedAt } } }); return Promise.resolve({ ok: true }); }),
  onInstallersChanged: (listener: (state: InstallersState) => void) => { listeners.add(listener); return () => { listeners.delete(listener); }; },
};

const host: PaletteHost = {
  inWindow: false,
  isMac: () => false,
  activeSessionId: () => 's1',
  openSessions: () => new Map([['s1', { session, terminal: { focus: focused } }]]),
  sessionMap: () => new Map(),
  attention: () => attention,
  busy: () => busy,
};

beforeEach(() => {
  state = { installers: [POWERS, DESIGN, MINE], runs: {}, settings: { ...DEFAULT_SETTINGS }, changedDefaults: 1, clis: ['claude', 'codex'] };
  sent = [];
  listeners = new Set();
  session = { sessionId: 's1', runtime: 'claude', projectPath: '/work/shop' };
  attention.clear();
  busy.clear();
  vi.clearAllMocks();
  localStorage.clear();
  vi.stubGlobal('api', api);
});
afterEach(() => {
  cleanup();
  controller.installers.dispose();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

async function openTab({ with: changes = {} }: { with?: Partial<PaletteHost> } = {}): Promise<ReturnType<typeof userEvent.setup>> {
  const user = userEvent.setup();
  controller = new CommandPaletteController({ ...host, ...changes });
  await controller.loadClis();
  render(<CommandPaletteHooked controller={controller} />);
  await act(() => controller.open());
  await user.click(screen.getByRole('tab', { name: 'Installers' }));
  return user;
}
const rows = () => screen.queryAllByRole('option').map(row => row.querySelector('.cmdp-cmd')?.textContent);
const inside = (selector: string) => within(document.querySelector<HTMLElement>(selector) ?? document.createElement('div'));
const details = () => inside('.cmdp-details');
const confirm = (name: string) => inside('.cmdp-confirm').getByRole('button', { name });
const dialog = () => document.querySelector('.cmdp-ask');
const answer = (name: string) => inside('.cmdp-ask').getByRole('button', { name });
/** What was typed in the session first, and where. */
const typed = () => ({ session: sent.at(0)?.[0], text: sent.at(0)?.[1] ?? '' });
const button = (name: string | RegExp) => details().getByRole('button', { name });
const pick = (user: ReturnType<typeof userEvent.setup>, name: string) => user.click(screen.getByRole('option', { name: text => text.startsWith(name) }));
const PROMPT_START = 'Install superpowers for the coding agent of this session (Claude Code).\x1b[13;2u\x1b[13;2uLink: https://github.com/obra/superpowers';

test('the last tab has the list on one side, and the one selected on the other', async () => {
  await openTab();
  expect(screen.getAllByRole('tab').map(tab => tab.textContent)).toEqual(['Commands', 'Shortcuts', 'Installers']);
  expect(rows()).toEqual(['superpowers', 'impeccable', 'tool']);
  expect(screen.getByRole('option', { name: /superpowers/ })).toHaveTextContent('superpowersobraSkills for agents.');
  expect(details().getByText(/Many of them/)).toHaveTextContent('Skills for agents. Many of them.');
  expect(details().getByText('https://github.com/obra/superpowers')).toBeInTheDocument();
  expect(details().getByText('Workflow')).toBeInTheDocument();
  expect(screen.queryByText('A note about the commands.')).toBeNull();
  expect(screen.getByPlaceholderText('Search installers')).toHaveFocus();
});

test('where each entry comes from shows in its details, and its link opens in the browser', async () => {
  const user = await openTab();
  expect(details().getByText('Default')).toBeInTheDocument();
  await pick(user, 'impeccable');
  expect(details().getByText('Changed')).toBeInTheDocument();
  await pick(user, 'tool');
  expect(details().getByText('Yours')).toBeInTheDocument();
  await user.click(button('Open link'));
  expect(api.openExternal).toHaveBeenCalledWith('https://example.com/tool');
});

test('the list says it is loading, then why it could not', async () => {
  let fail: (err: Error) => void = () => {};
  api.getInstallers.mockImplementationOnce(() => new Promise((_resolve, reject) => { fail = reject; }));
  await openTab();
  expect(screen.getByText('Loading installers…')).toBeInTheDocument();
  await act(async () => { fail(new Error('no database')); await Promise.resolve(); });
  expect(screen.getByRole('alert')).toHaveTextContent('no database');
});

test('Insert types the whole prompt without sending it, and goes back to the terminal', async () => {
  const user = await openTab();
  await user.click(button('Insert'));
  expect(sent).toHaveLength(1);
  expect(typed().session).toBe('s1');
  expect(typed().text.startsWith(PROMPT_START)).toBe(true);
  expect(typed().text).not.toMatch(/[\r\n]/);
  expect(document.querySelector('.cmdp')).toBeNull();
  expect(focused).toHaveBeenCalled();
});

test('Run asks first, then types the prompt and presses Enter', async () => {
  const user = await openTab();
  await user.click(button('Run'));
  expect(sent).toEqual([]);
  expect(dialog()).toHaveTextContent(/Install superpowers in this session\?.*Claude Code follows the steps of https:\/\/github.com\/obra\/superpowers.*in the terminal/);
  await user.click(answer('Run'));
  expect(sent).toHaveLength(1);
  await vi.waitFor(() => { expect(sent[1]).toEqual(['s1', '\r']); });
});

test('with the question turned off in Settings, Run goes at once', async () => {
  state.settings.confirm = false;
  const user = await openTab();
  await user.click(button('Run'));
  expect(sent).toHaveLength(1);
  await vi.waitFor(() => { expect(sent[1]).toEqual(['s1', '\r']); });
});

test('the keys choose, insert and run, as in the other tabs', async () => {
  const user = await openTab();
  await user.keyboard('{ArrowDown}');
  expect(screen.getByRole('option', { selected: true })).toHaveTextContent('impeccable');
  await user.keyboard('{ArrowUp}{ArrowUp}');
  expect(screen.getByRole('option', { selected: true })).toHaveTextContent('tool');
  await user.keyboard('{Control>}{Enter}{/Control}');
  expect(dialog()).not.toBeNull();
  await user.keyboard('{Escape}');
  expect(dialog()).toBeNull();
  expect(screen.getByPlaceholderText('Search installers')).toHaveFocus();
  await user.keyboard('{Tab}');
  expect(screen.getByRole('tab', { selected: true })).toHaveTextContent('Commands');
  await user.keyboard('{Shift>}{Tab}{/Shift}{Enter}');
  expect(typed().text).toContain('Install superpowers');
});

test('while the CLI works Run waits, and while it asks something Insert asks too', async () => {
  busy.set('s1', true);
  const user = await openTab();
  expect(button('Run')).toBeDisabled();
  expect(details().getByText('Runs after the current turn.')).toBeInTheDocument();
  await act(() => controller.installers.act('run'));
  expect(sent).toEqual([]);
  attention.add('s1');
  act(() => { controller.render(); });
  await user.click(button('Insert'));
  expect(sent).toEqual([]);
  await user.click(confirm('Insert'));
  expect(sent).toHaveLength(1);
});

test('Run in background says what it does and where, then runs out of sight', async () => {
  const user = await openTab();
  await user.click(button('Run in background'));
  for (const said of ['Claude Code', '/work/shop', 'https://github.com/obra/superpowers', 'every permission', 'Within 15 minutes a notification']) expect(dialog()).toHaveTextContent(said);
  expect(api.runInstaller).not.toHaveBeenCalled();
  await user.click(answer('Run in background'));
  expect(api.runInstaller).toHaveBeenCalledWith('d1', { sessionId: 's1', cli: 'claude' });
  expect(sent).toEqual([]);
  expect(details().getByRole('status')).toHaveTextContent('Waiting for another install to end.');
  expect(button('Run in background')).toBeDisabled();
});

test('the question can be refused, and names the CLI chosen in Settings', async () => {
  state.settings.engine = 'codex';
  session = { sessionId: 's1', runtime: 'claude' };
  const user = await openTab();
  await user.click(button('Run in background'));
  expect(dialog()).toHaveTextContent(/Codex.*in this session's folder/);
  await user.click(answer('Cancel'));
  expect(dialog()).toBeNull();
  expect(document.querySelector('.cmdp'), 'a click in the dialog is not one outside the palette').not.toBeNull();
  expect(api.runInstaller).not.toHaveBeenCalled();
});

test('an install that cannot start says why, until something else is done', async () => {
  state.settings.confirm = false;
  api.runInstaller.mockResolvedValueOnce({ ok: false, error: 'Codex is turned off in Settings → Agents.' });
  const user = await openTab();
  await user.click(button('Run in background'));
  expect(screen.getByRole('alert')).toHaveTextContent('Codex is turned off');
  await pick(user, 'impeccable');
  expect(screen.queryByRole('alert')).toBeNull();
});

test('a run is followed to its end, and can be cancelled', async () => {
  const user = await openTab();
  act(() => { tell({ runs: { d1: RUN } }); });
  expect(screen.getByRole('option', { name: /superpowers/ })).toHaveTextContent('Installing…');
  expect(details().getByRole('status')).toHaveTextContent(/Installing with Claude Code since \d/);
  await user.click(within(details().getByRole('status')).getByRole('button', { name: 'Cancel' }));
  expect(api.cancelInstaller).toHaveBeenCalledWith('d1');
  expect(details().getByRole('status')).toHaveTextContent('Cancelled');
  expect(screen.getByRole('option', { name: /superpowers/ })).toHaveTextContent('superpowersobraSkills');
});

test('the end of a run: what it was, when, with what, and what the agent said', async () => {
  const ended = { ...RUN, endedAt: RUN.startedAt + 60_000 };
  await openTab();
  const says = (run: Partial<InstallerRun>): string => {
    act(() => { tell({ runs: { d1: { ...ended, ...run } } }); });
    return details().getByRole('status').textContent;
  };
  expect(says({ status: 'installed', summary: 'In ~/.claude.' })).toMatch(/^InstalledDec 16, 2026.*Claude Code · \/work\/shopIn ~\/\.claude\.$/);
  expect(screen.getByRole('option', { name: /superpowers/ })).toHaveTextContent('Installed');
  expect(says({ status: 'already', summary: '' })).toMatch(/^Already installed/);
  expect(says({ status: 'failed', summary: 'It needs sudo.' })).toMatch(/^Not installed.*It needs sudo\.$/);
  expect(screen.getByRole('option', { name: /superpowers/ })).toHaveTextContent('Failed');
  expect(says({ status: 'interrupted' })).toMatch(/^Interrupted: Axiboard was closed/);
});

test('a plain terminal has no agent to ask: the prompt is copied, or the chosen CLI runs it', async () => {
  session = { sessionId: 's1', type: 'terminal' };
  const user = await openTab();
  expect(details().queryByRole('button', { name: 'Insert' })).toBeNull();
  expect(details().queryByRole('button', { name: 'Run' })).toBeNull();
  await user.keyboard('{Control>}{Enter}{/Control}');
  expect(dialog()).toBeNull();
  await user.click(button('Copy prompt'));
  expect(api.writeClipboard).toHaveBeenCalledWith(expect.stringContaining('Install superpowers for the coding agent of this session (Claude Code).\n\nLink:'));
  expect(button('Copied')).toBeInTheDocument();
  await waitFor(() => button('Copy prompt'), { timeout: 3000 });
  await user.click(screen.getByRole('button', { name: 'Codex' }));
  await user.click(screen.getByRole('tab', { name: 'Installers' }));
  await user.click(button('Run in background'));
  await user.click(answer('Run in background'));
  expect(api.runInstaller).toHaveBeenCalledWith('d1', { sessionId: 's1', cli: 'codex' });
  expect(sent).toEqual([]);
});

test('the search looks in the installers only, with the tabs still there', async () => {
  const user = await openTab();
  await user.keyboard('design');
  expect(rows()).toEqual(['impeccable']);
  await user.keyboard('zzz');
  expect(rows()).toEqual([]);
  expect(screen.getAllByText('Nothing matches.')).toHaveLength(2);
  await user.keyboard('{Enter}{ArrowDown}');
  expect(sent).toEqual([]);
  await user.click(screen.getByRole('tab', { name: 'Commands' }));
  expect(screen.queryByRole('button', { name: /categories/i })).toBeNull();
});

test('the categories: all at first, then the ones chosen, remembered', async () => {
  const user = await openTab();
  await user.click(screen.getByRole('button', { name: 'All categories' }));
  const box = (name: string) => screen.getByRole('checkbox', { name });
  expect(screen.getAllByRole('checkbox').map(one => one.parentElement?.textContent)).toEqual(['All categories', 'Design', 'Workflow']);
  expect(box('All categories')).toBeChecked();
  await user.click(box('Design'));
  expect(rows()).toEqual(['impeccable']);
  expect(box('All categories')).not.toBeChecked();
  await user.click(box('Workflow'));
  expect(rows()).toHaveLength(3);
  expect(screen.getByRole('button', { name: '2 categories' })).toBeInTheDocument();
  await user.click(box('Design'));
  expect(rows()).toEqual(['superpowers', 'tool']);
  expect(screen.getByRole('button', { name: 'Workflow' })).toBeInTheDocument();
  act(() => { controller.close(); });
  cleanup();
  const again = await openTab();
  expect(rows()).toEqual(['superpowers', 'tool']);
  await again.click(screen.getByRole('button', { name: 'Workflow' }));
  await again.click(box('Workflow'));
  expect(rows()).toHaveLength(3);
  await again.click(box('Design'));
  await again.click(box('All categories'));
  expect(rows()).toHaveLength(3);
  expect(screen.getByRole('button', { name: 'All categories' })).toBeInTheDocument();
});

test('the menu of the categories closes with Escape and with a click elsewhere', async () => {
  const user = await openTab();
  const open = () => user.click(screen.getByRole('button', { name: 'All categories' }));
  await open();
  await user.keyboard('{Escape}');
  expect(screen.queryByRole('checkbox')).toBeNull();
  expect(document.querySelector('.cmdp')).not.toBeNull();
  await open();
  await user.keyboard('x');
  fireEvent.mouseDown(screen.getByText(/choose/));
  expect(screen.queryByRole('checkbox')).toBeNull();
  await open();
  await open();
  expect(screen.queryByRole('checkbox')).toBeNull();
});

test('a category chosen that is not there any more does not hide the list', async () => {
  localStorage.setItem('commandPalette.installerCategories', '["Gone","Design"]');
  await openTab();
  expect(rows()).toEqual(['impeccable']);
  act(() => { tell({ installers: [POWERS] }); });
  expect(rows()).toEqual(['superpowers']);
  cleanup();
  localStorage.setItem('commandPalette.installerCategories', '{broken');
  await openTab();
  expect(rows(), 'a filter that cannot be read is no filter').toEqual(['superpowers']);
});

const field = (name: string) => screen.getByRole<HTMLInputElement>(name === 'Category' ? 'combobox' : 'textbox', { name });

test('+ adds an entry in a category there is, and selects it', async () => {
  const user = await openTab();
  await user.click(screen.getByRole('button', { name: 'Add an installer' }));
  expect(field('Link')).toHaveFocus();
  expect(within(field('Category')).getAllByRole('option').map(option => option.textContent)).toEqual(['Choose…', 'Design', 'Workflow', 'Custom…']);
  await user.type(field('Link'), 'https://a.dev/new');
  await user.type(field('Description'), 'New one.{Enter}Two lines.');
  await user.selectOptions(field('Category'), 'Design');
  await user.click(button('Add'));
  expect(api.saveInstaller).toHaveBeenCalledWith(null, { url: 'https://a.dev/new', description: 'New one.\nTwo lines.', category: 'Design' });
  expect(screen.getByRole('option', { selected: true })).toHaveTextContent('new');
  expect(screen.queryByRole('textbox', { name: 'Link' })).toBeNull();
});

test('a category written by hand is in the list from then on', async () => {
  localStorage.setItem('commandPalette.installerCategories', '["Design"]');
  const user = await openTab();
  await user.keyboard('imp');
  await user.click(screen.getByRole('button', { name: 'Add an installer' }));
  expect(field('Category')).toHaveValue('Design');
  await user.type(field('Link'), 'https://a.dev/game');
  await user.type(field('Description'), 'A game.');
  await user.selectOptions(field('Category'), 'Custom…');
  await user.type(field('New category'), 'Games');
  await user.click(button('Add'));
  expect(api.saveInstaller).toHaveBeenCalledWith(null, { url: 'https://a.dev/game', description: 'A game.', category: 'Games' });
  expect(rows()).toEqual(['impeccable', 'game']);
  await user.click(screen.getByRole('button', { name: '2 categories' }));
  expect(screen.getByRole('checkbox', { name: 'Games' })).toBeChecked();
});

test('what is wrong with an entry is said in the form, which stays', async () => {
  const user = await openTab();
  await user.click(screen.getByRole('button', { name: 'Add an installer' }));
  await user.click(button('Add'));
  expect(screen.getByRole('alert')).toHaveTextContent('Write the link of the tool.');
  expect(field('Link')).toBeInTheDocument();
  await user.click(button('Cancel'));
  expect(screen.queryByRole('textbox', { name: 'Link' })).toBeNull();
  expect(api.saveInstaller).toHaveBeenCalledTimes(1);
});

test('an entry is changed in the same form, which Escape leaves', async () => {
  const user = await openTab();
  await user.click(button('Edit superpowers'));
  expect(field('Link')).toHaveValue('https://github.com/obra/superpowers');
  expect(field('Category')).toHaveValue('Workflow');
  await user.keyboard('{Escape}');
  expect(screen.queryByRole('textbox', { name: 'Link' })).toBeNull();
  expect(document.querySelector('.cmdp')).not.toBeNull();
  await user.click(button('Edit superpowers'));
  await user.clear(field('Description'));
  await user.type(field('Description'), 'Better.');
  await user.click(button('Save'));
  expect(api.saveInstaller).toHaveBeenCalledWith('d1', { url: POWERS.url, description: 'Better.', category: 'Workflow' });
  expect(details().getByText('Better.')).toBeInTheDocument();
});

test('what is being written survives a change that comes from elsewhere', async () => {
  const user = await openTab();
  await user.click(screen.getByRole('button', { name: 'Add an installer' }));
  await user.type(field('Link'), 'https://a.dev/');
  act(() => { tell({ runs: { d1: RUN } }); controller.render(); });
  expect(field('Link')).toHaveValue('https://a.dev/');
  expect(field('Link')).toHaveFocus();
});

test('the form closes when another entry or another tab is chosen', async () => {
  const user = await openTab();
  const add = () => user.click(screen.getByRole('button', { name: 'Add an installer' }));
  await add();
  await pick(user, 'impeccable');
  expect(screen.queryByRole('textbox', { name: 'Link' })).toBeNull();
  await add();
  await user.click(screen.getByRole('tab', { name: 'Commands' }));
  await user.click(screen.getByRole('tab', { name: 'Installers' }));
  expect(screen.queryByRole('textbox', { name: 'Link' })).toBeNull();
});

test('an entry is deleted after a question, which says how the app\'s own come back', async () => {
  const user = await openTab();
  await user.click(button('Delete superpowers'));
  expect(document.querySelector('.cmdp-confirm')).toHaveTextContent('Settings → Installers brings it back');
  await user.click(button('Delete'));
  expect(api.deleteInstaller).toHaveBeenCalledWith('d1');
  expect(rows()).toEqual(['impeccable', 'tool']);
  await pick(user, 'tool');
  await user.click(button('Delete tool'));
  expect(document.querySelector('.cmdp-confirm')).not.toHaveTextContent('brings it back');
  await user.click(button('Cancel'));
  expect(api.deleteInstaller).toHaveBeenCalledTimes(1);
});

test('an empty list says how to fill it', async () => {
  state.installers = [];
  await openTab();
  expect(screen.getByText(/No installers\. Add one with \+/)).toBeInTheDocument();
});

test('the window of its own gets the folder of the session', async () => {
  const user = await openTab();
  await user.click(screen.getByRole('button', { name: 'Open in a window of its own' }));
  expect(api.openCommandsWindow).toHaveBeenCalledWith(expect.objectContaining({ sessionId: 's1', folder: '/work/shop' }));
});

test('newer docs of the CLI leave the entry selected as it is', async () => {
  const user = await openTab();
  await pick(user, 'tool');
  await act(() => controller.catalogUpdated({ cli: 'claude' }));
  expect(screen.getByRole('option', { selected: true })).toHaveTextContent('tool');
});

test('an entry deleted in another window leaves the selection on the one that was chosen', async () => {
  const user = await openTab();
  await pick(user, 'tool');
  act(() => { tell({ installers: [DESIGN, MINE] }); });
  expect(screen.getByRole('option', { selected: true })).toHaveTextContent('tool');
  await user.click(screen.getByRole('tab', { name: 'Commands' }));
  act(() => { tell({ installers: [POWERS, DESIGN, MINE] }); });
  expect(screen.getByRole('option', { selected: true })).toHaveTextContent('/compact');
});

test('nothing is asked of a palette that closed meanwhile', async () => {
  await openTab();
  act(() => { controller.close(); });
  await act(() => controller.installers.act('insert'));
  act(() => { tell({ runs: { d1: RUN } }); controller.installers.toggleCategory('Design'); });
  await act(() => controller.installers.save({ url: 'https://a.dev/late', description: 'Late.', category: 'Design' }));
  expect(state.installers).toHaveLength(4);
  expect(sent).toEqual([]);
  expect(document.querySelector('.cmdp')).toBeNull();
});

test('the session the palette was opened for gets the prompt, also when it is not in front any more', async () => {
  let front: string | null = 's1';
  const user = await openTab({ with: { activeSessionId: () => front } });
  front = null;
  act(() => { controller.togglePin(); });
  await user.click(button('Insert'));
  expect(typed().session).toBe('s1');
  expect(document.querySelector('.cmdp'), 'pinned: it stays open').not.toBeNull();
});
