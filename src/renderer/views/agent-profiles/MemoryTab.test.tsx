// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Memory tab: the space used, the scopes it filters on, what sessions propose (nothing used until the user's yes),
// and every change of an entry, with what main refuses told and what was typed kept.
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import type { MockInstance } from 'vitest';

vi.mock('./agent-sessions', async (original) => ({ ...(await original<typeof import('./agent-sessions')>()), openAgentSession: vi.fn() }));
vi.mock('../../editor/MergeView', () => ({
  MergeView: (props: { original: string; modified: string }) => (
    <pre data-testid="merge">
      {props.original}|{props.modified}
    </pre>
  ),
}));

import { agent, fakeApi, project, type FakeApi } from '../../../../testing/agent-page-kit';
import { callsOf, must } from '../../../../testing/must';
import type { AgentMemory } from '../../../../shared/src/agent-knowledge';
import { app, sessionMap } from '../../app/shell/state';
import { openAgentSession } from './agent-sessions';
import { setLearnDialogOpener } from './learn-dialog';
import { MemoryTab } from './MemoryTab';

let page: FakeApi;
let alert: MockInstance;
let confirm: MockInstance;
const learn = vi.fn();

const entry = (over: Partial<AgentMemory> = {}): AgentMemory => ({
  id: 'm1',
  profileId: 'a1',
  projectId: null,
  repository: null,
  kind: 'fact',
  text: 'Uses pnpm',
  state: 'active',
  replaces: null,
  removes: false,
  pinned: false,
  by: 'user',
  sourceSessionId: null,
  evidence: [],
  stale: false,
  staleReason: '',
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
  ...over,
});

beforeEach(() => {
  page = fakeApi();
  alert = vi.spyOn(window, 'alert').mockImplementation(() => {});
  confirm = vi.spyOn(window, 'confirm').mockReturnValue(true);
  app.cachedProjectTree = { projects: [project('p1', 'Fernwood Shop')] };
  app.cachedProjectTreeAll = app.cachedProjectTree;
  setLearnDialogOpener(learn);
  learn.mockClear();
});

afterEach(() => {
  sessionMap().clear();
  vi.restoreAllMocks();
});

const flush = (): Promise<void> => act(async () => {});
const press = async (element: Element): Promise<void> => {
  await act(() => {
    fireEvent.click(element);
    return Promise.resolve();
  });
};
const button = (name: string | RegExp, scope: HTMLElement = document.body): HTMLElement => within(scope).getByRole('button', { name });
const row = (id: string): HTMLElement => must(document.querySelector<HTMLElement>(`[data-memory-id="${id}"]`));
const type = (label: string, value: string): void => {
  fireEvent.change(screen.getByLabelText(label), { target: { value } });
};
const field = (label: string): HTMLInputElement => screen.getByLabelText<HTMLInputElement>(label);

async function show(entries: AgentMemory[], used = 0, budget = 6000): Promise<void> {
  must(page.api.getAgentMemory).mockResolvedValue({ entries, used, budget });
  render(<MemoryTab profile={agent()} row={undefined} reload={() => {}} />);
  await flush();
}

test('says it is loading, why it could not be read, and reads again on Retry', async () => {
  must(page.api.getAgentMemory).mockResolvedValueOnce({ error: 'The database is locked' });
  render(<MemoryTab profile={agent()} row={undefined} reload={() => {}} />);
  expect(screen.getByText('Loading…')).toBeInTheDocument();
  await flush();
  expect(screen.getByRole('alert')).toHaveTextContent('The database is locked');
  must(page.api.getAgentMemory).mockResolvedValue({ entries: [], used: 0, budget: 6000 });
  await press(button('Retry'));
  expect(screen.getByText(/Nothing to remember here yet/)).toBeInTheDocument();
  expect(page.api.checkAgentMemory).toHaveBeenCalledWith('a1');
});

test('a read that answers nothing or throws is an error, not an empty memory', async () => {
  must(page.api.getAgentMemory).mockResolvedValueOnce(undefined);
  render(<MemoryTab profile={agent()} row={undefined} reload={() => {}} />);
  await flush();
  expect(screen.getByRole('alert')).toHaveTextContent('No answer');
  must(page.api.getAgentMemory).mockRejectedValue(new Error('channel closed'));
  await press(button('Retry'));
  expect(screen.getByRole('alert')).toHaveTextContent('channel closed');
});

test('the bar says how full the memory is, never past its end', async () => {
  await show([], 9000, 6000);
  expect(screen.getByText('100% of 6,000 characters')).toBeInTheDocument();
  expect(screen.getByRole('meter')).toHaveAttribute('aria-valuenow', '6000');
});

test('a budget of nothing reads as empty', async () => {
  await show([], 5, 0);
  expect(screen.getByText('0% of 0 characters')).toBeInTheDocument();
});

test('the filter keeps one scope, and a repository named like another says its whole key', async () => {
  await show([
    entry({ id: 'all', text: 'everywhere entry' }),
    entry({ id: 'proj', text: 'project entry', projectId: 'p1' }),
    entry({ id: 'gone', text: 'orphan entry', projectId: 'p9' }),
    entry({ id: 'r1', text: 'first repo', repository: '/work/one/api' }),
    entry({ id: 'r2', text: 'second repo', repository: '/work/two/api' }),
  ]);
  const chips = within(screen.getByRole('group', { name: 'Show' }))
    .getAllByRole('button')
    .map((one) => one.textContent);
  expect(chips).toEqual(['All', 'Everywhere', 'Fernwood Shop', 'A project that is gone', 'Repository api (/work/one/api)', 'Repository api (/work/two/api)']);
  await press(button('Everywhere'));
  expect(screen.getByText('everywhere entry')).toBeInTheDocument();
  expect(screen.queryByText('project entry')).toBeNull();
  expect(screen.queryByText('first repo')).toBeNull();
  await press(button('Fernwood Shop'));
  expect(screen.getByText('project entry')).toBeInTheDocument();
  expect(screen.queryByText('everywhere entry')).toBeNull();
  await press(button('Repository api (/work/two/api)'));
  expect(screen.getByText('second repo')).toBeInTheDocument();
  expect(screen.queryByText('first repo')).toBeNull();
});

test('pinned entries come first, then the latest changed; proposals oldest first', async () => {
  await show([
    entry({ id: 'old', updatedAt: '2026-01-01T00:00:00.000Z' }),
    entry({ id: 'new', updatedAt: '2026-03-01T00:00:00.000Z' }),
    entry({ id: 'pin', pinned: true }),
    entry({ id: 'late', state: 'proposed', createdAt: '2026-02-01T00:00:00.000Z' }),
    entry({ id: 'early', state: 'proposed', createdAt: '2026-01-01T00:00:00.000Z' }),
  ]);
  const ids = [...document.querySelectorAll('[data-memory-id]')].map((one) => one.getAttribute('data-memory-id'));
  expect(ids).toEqual(['early', 'late', 'pin', 'new', 'old']);
});

test('an entry says where it comes from: you, a session by name, a draft of Axiboard', async () => {
  sessionMap().set('s1', { sessionId: 's1', name: 'Fix the login' });
  sessionMap().set('s2', { sessionId: 's2', summary: 'Read the logs' });
  await show([
    entry({ id: 'mine' }),
    entry({ id: 'named', by: 'session', sourceSessionId: 's1' }),
    entry({ id: 'summed', by: 'session', sourceSessionId: 's2' }),
    entry({ id: 'unknown', by: 'session', sourceSessionId: 's3' }),
    entry({ id: 'unsaid', by: 'session' }),
    entry({ id: 'drafted', by: 'learn', evidence: ['quote: we use pnpm', 'src/a.ts'] }),
  ]);
  expect(row('mine')).toHaveTextContent('from you');
  expect(row('unsaid')).toHaveTextContent('from a session');
  expect(row('drafted')).toHaveTextContent('drafted by Axiboard');
  expect(row('summed')).toHaveTextContent('from Read the logs');
  expect(row('unknown')).toHaveTextContent('from a session');
  expect(within(row('drafted')).getByText('src/a.ts').tagName).toBe('CODE');
  expect(within(row('drafted')).getByText('quote: we use pnpm').tagName).toBe('SPAN');
  await press(button('from Fix the login', row('named')));
  expect(openAgentSession).toHaveBeenCalledWith('s1');
});

test('a proposal is used only on Accept, and Discard says no', async () => {
  await show([
    entry({ id: 'm1', text: 'old words' }),
    entry({ id: 'c1', state: 'proposed', replaces: 'm1', text: 'new words', by: 'session' }),
    entry({ id: 'r1', state: 'proposed', replaces: 'm1', removes: true, text: 'old words' }),
    entry({ id: 'x1', state: 'proposed', removes: true, text: 'lost one', replaces: 'gone' }),
    entry({ id: 'n1', state: 'proposed', text: 'a new one' }),
  ]);
  const changed = within(row('c1')).getByRole('group', { name: 'Proposed change' });
  expect(changed.querySelector('del')).toHaveTextContent('old words');
  expect(changed.querySelector('ins')).toHaveTextContent('new words');
  expect(within(row('r1')).getByRole('group', { name: 'Proposed removal' }).querySelector('ins')).toBeNull();
  expect(row('x1')).toHaveTextContent('Remove: lost one');
  expect(within(row('x1')).queryByRole('button', { name: 'Edit' })).toBeNull();
  expect(page.api.decideAgentMemory).not.toHaveBeenCalled();
  must(page.api.decideAgentMemory).mockResolvedValue({ ok: true });
  await press(button('Accept', row('c1')));
  await press(button('Discard', row('n1')));
  expect(must(page.api.decideAgentMemory).mock.calls).toEqual([
    ['c1', true],
    ['n1', false],
  ]);
});

test('Accept and Discard are off while the answer is on its way, so it is sent once', async () => {
  await show([entry({ id: 'n1', state: 'proposed', text: 'a new one' })]);
  let answer: (value: unknown) => void = () => {};
  must(page.api.decideAgentMemory).mockImplementation(() => new Promise((resolve) => (answer = resolve)));
  await press(button('Accept', row('n1')));
  expect(button('Accept', row('n1'))).toBeDisabled();
  expect(button('Discard', row('n1'))).toBeDisabled();
  await press(button('Accept', row('n1')));
  expect(page.api.decideAgentMemory).toHaveBeenCalledOnce();
  await act(() => {
    answer({ error: 'no' });
    return Promise.resolve();
  });
  expect(button('Discard', row('n1'))).toBeEnabled();
});

test('a proposal can be edited before it is accepted, keeping it on a refusal', async () => {
  await show([entry({ id: 'n1', state: 'proposed', text: 'a new one', evidence: ['source: README', 'src/a.ts'] })]);
  await press(button('Edit', row('n1')));
  expect(field('Files and symbols it cites').value).toBe('src/a.ts');
  type('Memory', '  a better one ');
  must(page.api.changeAgentMemory).mockResolvedValueOnce({ error: 'Looks like a secret' });
  await press(button('Save'));
  expect(alert).toHaveBeenCalledWith('Looks like a secret');
  expect(field('Memory').value).toBe('  a better one ');
  must(page.api.changeAgentMemory).mockResolvedValue({ id: 'n1' });
  await press(button('Save'));
  expect(page.api.changeAgentMemory).toHaveBeenLastCalledWith('n1', expect.objectContaining({ text: 'a better one', evidence: ['src/a.ts'] }));
  expect(screen.queryByRole('textbox', { name: 'Memory' })).toBeNull();
});

test('Cancel leaves the editor of a proposal, asking only when something was typed', async () => {
  await show([entry({ id: 'n1', state: 'proposed' })]);
  await press(button('Edit', row('n1')));
  await press(button('Cancel'));
  expect(confirm).not.toHaveBeenCalled();
  await press(button('Edit', row('n1')));
  type('Files and symbols it cites', 'a.ts');
  confirm.mockReturnValueOnce(false);
  await press(button('Cancel'));
  expect(field('Files and symbols it cites').value).toBe('a.ts');
  fireEvent.keyDown(field('Memory'), { key: 'Escape' });
  expect(screen.queryByRole('textbox', { name: 'Memory' })).toBeNull();
});

test('a new entry takes its scope from the filter; Cmd+Enter saves once, and not while empty or over the citations', async () => {
  must(page.api.getAgentRepositories).mockResolvedValue([{ key: '/work/api', name: 'api', projectIds: ['p1'] }]);
  await show([entry({ projectId: 'p1' })]);
  await press(button('Fernwood Shop'));
  await press(button('Add'));
  await flush();
  expect(field('Scope').value).toBe('p1');
  const memory = field('Memory');
  fireEvent.keyDown(memory, { key: 'Enter', metaKey: true });
  expect(page.api.addAgentMemory).not.toHaveBeenCalled();
  type('Memory', 'Run the linter');
  type('Files and symbols it cites', 'a,b,c,d,e,f,g,h,i');
  expect(button('Save')).toBeDisabled();
  type('Files and symbols it cites', ' a.ts, ,b() ');
  type('Kind', 'lesson');
  await press(screen.getByRole('checkbox'));
  let answer: (value: unknown) => void = () => {};
  must(page.api.addAgentMemory).mockReturnValue(new Promise((resolve) => (answer = resolve)));
  fireEvent.keyDown(memory, { key: 'Enter', ctrlKey: true });
  fireEvent.keyDown(memory, { key: 'Enter', ctrlKey: true });
  expect(page.api.addAgentMemory).toHaveBeenCalledTimes(1);
  expect(page.api.addAgentMemory).toHaveBeenCalledWith('a1', { text: 'Run the linter', kind: 'lesson', projectId: 'p1', repository: null, pinned: true, evidence: ['a.ts', 'b()'] });
  await act(() => {
    answer({ id: 'm2' });
    return Promise.resolve();
  });
  expect(screen.queryByRole('textbox', { name: 'Memory' })).toBeNull();
});

test('the scope can be everywhere, a project or a repository, with the one of the entry even when it is gone', async () => {
  must(page.api.getAgentRepositories).mockResolvedValue([{ key: '/work/api', name: 'api', projectIds: ['p1'] }]);
  await show([entry({ id: 'm1', projectId: 'p9' }), entry({ id: 'm2', repository: '/elsewhere/web' })]);
  await press(button('Edit', row('m1')));
  await flush();
  const options = (): (string | null)[] => [...field('Scope').querySelectorAll('option')].map((one) => one.textContent);
  expect(options()).toEqual(['Everywhere', 'Fernwood Shop', 'A project that is gone', 'Repository api']);
  type('Scope', 'repository:/work/api');
  must(page.api.changeAgentMemory).mockResolvedValue({ id: 'm1' });
  await press(button('Save'));
  expect(page.api.changeAgentMemory).toHaveBeenLastCalledWith('m1', expect.objectContaining({ projectId: null, repository: '/work/api' }));
  await press(button('Edit', row('m2')));
  await flush();
  expect(field('Scope').value).toBe('repository:/elsewhere/web');
  expect(options()).toContain('Repository web');
  type('Scope', '');
  await press(button('Save'));
  expect(page.api.changeAgentMemory).toHaveBeenLastCalledWith('m2', expect.objectContaining({ projectId: null, repository: null }));
  await press(button('Edit', row('m1')));
  type('Scope', 'p1');
  await press(button('Save'));
  expect(page.api.changeAgentMemory).toHaveBeenLastCalledWith('m1', expect.objectContaining({ projectId: 'p1', repository: null }));
});

test('a new entry of a repository filter starts there, and an unknown kind reads as a fact', async () => {
  await show([entry({ repository: '/work/api' })]);
  await press(button('Repository api'));
  await press(button('Add'));
  expect(field('Scope').value).toBe('repository:/work/api');
  type('Kind', 'lesson');
  type('Kind', 'nonsense');
  expect(field('Kind').value).toBe('fact');
  await press(button('Cancel'));
});

test('with words typed, another filter asks first and keeps them on no', async () => {
  await show([]);
  await press(button('Add'));
  expect(field('Scope').value).toBe('');
  type('Memory', 'half a thought');
  confirm.mockReturnValueOnce(false);
  await press(button('Everywhere'));
  expect(button('All')).toHaveAttribute('aria-pressed', 'true');
  expect(field('Memory').value).toBe('half a thought');
  await press(button('Everywhere'));
  expect(button('Everywhere')).toHaveAttribute('aria-pressed', 'true');
});

test('a refused new entry stays typed', async () => {
  await show([]);
  await press(button('Add'));
  type('Memory', 'x');
  must(page.api.addAgentMemory).mockResolvedValue({ error: 'The memory is full' });
  await press(button('Save'));
  expect(alert).toHaveBeenCalledWith('The memory is full');
  expect(field('Memory').value).toBe('x');
});

test('pin, unpin and delete call main; delete only after a yes', async () => {
  await show([entry({ id: 'm1' }), entry({ id: 'm2', pinned: true })]);
  must(page.api.changeAgentMemory).mockResolvedValue({ id: 'm1' });
  await press(button('Pin', row('m1')));
  await press(button('Unpin', row('m2')));
  expect(must(page.api.changeAgentMemory).mock.calls).toEqual([
    ['m1', { pinned: true }],
    ['m2', { pinned: false }],
  ]);
  confirm.mockReturnValueOnce(false);
  await press(button('Delete', row('m1')));
  expect(page.api.removeAgentMemory).not.toHaveBeenCalled();
  must(page.api.removeAgentMemory).mockResolvedValue({ ok: true });
  await press(button('Delete', row('m1')));
  expect(page.api.removeAgentMemory).toHaveBeenCalledWith('m1');
});

test('the toolbar asks for a session or a tidier memory of this agent', async () => {
  await show([]);
  await press(button('From a session…'));
  await press(button('Tidy up'));
  expect(callsOf(learn)).toEqual([[{ mode: 'session', profileId: 'a1' }], [{ mode: 'tidy', profileId: 'a1' }]]);
});

test('Verify passes over what is missing only on a yes', async () => {
  await show([entry({ id: 'm1', stale: true, staleReason: 'file not found: a.ts' }), entry({ id: 'm2', stale: true })]);
  expect(row('m1')).toHaveTextContent('No longer valid, file not found: a.ts: not given to sessions as a fact');
  expect(row('m2')).toHaveTextContent('No longer valid: not given');
  must(page.api.verifyAgentMemory).mockResolvedValue({ ok: true, stale: 'file not found: a.ts' });
  confirm.mockReturnValueOnce(false);
  await press(button('Verify', row('m1')));
  expect(must(page.api.verifyAgentMemory).mock.calls).toEqual([['m1', false]]);
  await press(button('Verify', row('m1')));
  expect(page.api.verifyAgentMemory).toHaveBeenLastCalledWith('m1', true);
  confirm.mockClear();
  must(page.api.verifyAgentMemory).mockResolvedValue({ ok: true, stale: '' });
  await press(button('Verify', row('m2')));
  expect(confirm).not.toHaveBeenCalled();
});

test('Move to the repository writes the text shown, and only after it is shown', async () => {
  await show([entry({ id: 'm1' })]);
  must(page.api.getAgentMemoryMove).mockImplementation((_id, file) =>
    Promise.resolve({
      targets: [
        { file: '/work/p1/CLAUDE.md', label: 'CLAUDE.md' },
        { file: '/work/p1/AGENTS.md', label: 'AGENTS.md' },
      ],
      file: typeof file === 'string' ? file : '/work/p1/CLAUDE.md',
      before: 'old',
      after: 'old and new',
    }),
  );
  await press(button('Move to the repository…', row('m1')));
  expect(screen.getByTestId('merge')).toHaveTextContent('old|old and new');
  await act(() => {
    type('File', '/work/p1/AGENTS.md');
    return Promise.resolve();
  });
  expect(page.api.getAgentMemoryMove).toHaveBeenLastCalledWith('m1', '/work/p1/AGENTS.md');
  must(page.api.moveAgentMemory).mockResolvedValueOnce({ error: 'The file changed' });
  await press(button('Write and remove from memory'));
  expect(alert).toHaveBeenCalledWith('The file changed');
  expect(page.api.moveAgentMemory).toHaveBeenLastCalledWith('m1', '/work/p1/AGENTS.md', 'old');
  must(page.api.getAgentMemory).mockClear();
  must(page.api.moveAgentMemory).mockResolvedValue({ ok: true });
  await press(button('Write and remove from memory'));
  expect(page.api.getAgentMemory).toHaveBeenCalled();
  await press(button('Cancel'));
  expect(screen.queryByTestId('merge')).toBeNull();
});

test('with no file to write to, the write stays off', async () => {
  await show([entry({ id: 'm1' })]);
  must(page.api.getAgentMemoryMove).mockResolvedValue({ error: 'No folder to write in' });
  await press(button('Move to the repository…', row('m1')));
  expect(screen.getByRole('alert')).toHaveTextContent('No folder to write in');
  expect(button('Write and remove from memory')).toBeDisabled();
});

test('an older answer that comes after a newer one is not shown, and a change of the agents reads again', async () => {
  let first: (value: unknown) => void = () => {};
  must(page.api.getAgentMemory).mockReturnValueOnce(new Promise((resolve) => (first = resolve)));
  render(<MemoryTab profile={agent()} row={undefined} reload={() => {}} />);
  must(page.api.getAgentMemory).mockResolvedValue({ entries: [entry({ text: 'the newer answer' })], used: 0, budget: 6000 });
  await act(() => {
    page.emit('onAgentProfilesChanged', 'a1');
    return Promise.resolve();
  });
  await act(() => {
    first({ entries: [entry({ text: 'the older answer' })], used: 0, budget: 6000 });
    return Promise.resolve();
  });
  expect(screen.getByText('the newer answer')).toBeInTheDocument();
  expect(screen.queryByText('the older answer')).toBeNull();
});

test('a repository that is the root of a disk is still named', async () => {
  await show([entry({ repository: '/' })]);
  expect(screen.getByRole('button', { name: 'Repository /' })).toBeInTheDocument();
});
