// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the learn dialog shows of an answer: proposals that wait, a skill to correct with its warnings, a draft or an
// agent from a project to create, the changes of a tidier memory one at a time; a corrected answer is not dropped unasked.
import { act, fireEvent, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import type { MockInstance } from 'vitest';

import { agentRow, fakeApi, project, type FakeApi } from '../../../../testing/agent-page-kit';
import { must } from '../../../../testing/must';
import { app } from '../../app/shell/state';
import { openLearnDialog, type LearnRequest } from './learn-dialog';
import { installLearn } from './learn-open';

let page: FakeApi;
let alert: MockInstance;
let confirm: MockInstance;
const openPage = vi.fn();

beforeEach(() => {
  page = fakeApi();
  alert = vi.spyOn(window, 'alert').mockImplementation(() => {});
  confirm = vi.spyOn(window, 'confirm').mockReturnValue(true);
  app.cachedProjectTree = { projects: [project('p1', 'Fernwood Shop')] };
  must(page.api.getAgentProfiles).mockResolvedValue([agentRow()]);
  must(page.api.prepareAgentLearn).mockResolvedValue({ jobId: 'j1', cli: 'claude', clis: ['claude'], account: 'a', provider: 'Anthropic', text: 't', characters: 1, tokens: 1, masked: 0 });
  must(page.api.cancelAgentLearn).mockResolvedValue({ ok: true });
  openPage.mockClear();
  installLearn(openPage);
});

afterEach(async () => {
  confirm.mockReturnValue(true);
  for (const name of ['Cancel', 'Close']) {
    const found = screen.queryAllByRole('button', { name })[0];
    if (found) await press(found);
  }
  document.body.innerHTML = '';
  vi.restoreAllMocks();
});

const flush = (): Promise<void> => act(async () => {});
const press = async (element: Element): Promise<void> => {
  await act(() => {
    fireEvent.click(element);
    return Promise.resolve();
  });
};
const button = (name: string | RegExp): HTMLElement => screen.getByRole('button', { name });
const type = (label: string, value: string): void => {
  fireEvent.change(screen.getByLabelText(label), { target: { value } });
};
const dialog = (): HTMLElement => screen.getByRole('dialog');

async function answered(result: unknown, request: LearnRequest = { mode: 'tidy', profileId: 'a1' }): Promise<void> {
  must(page.api.sendAgentLearn).mockResolvedValue(result);
  openLearnDialog(request);
  await flush();
  if (request.mode === 'describe') type('What should the agent do?', 'x');
  await press(button('Continue'));
  await press(button('Send'));
}

test('proposals say what waits and what was left out, and open the tab to review them', async () => {
  await answered({
    kind: 'proposals',
    profileId: 'a1',
    items: [
      { type: 'memory', title: 'Uses pnpm', quote: 'we use pnpm' },
      { type: 'skill', title: 'deploy', quote: 'deploy like this' },
    ],
    skipped: 2,
  });
  expect(dialog()).toHaveTextContent('Nothing is used until you accept it.');
  expect(dialog()).toHaveTextContent('Skill: deploy');
  expect(dialog()).toHaveTextContent('2 left out');
  expect(button('Review in Skills')).toBeInTheDocument();
  // Escape does not drop an answer that is on screen.
  await act(() => {
    fireEvent.keyDown(document, { key: 'Escape' });
    return Promise.resolve();
  });
  await press(button('Review in Memory'));
  expect(openPage).toHaveBeenCalledWith('a1', 'memory');
  expect(screen.queryByRole('dialog')).toBeNull();
});

test('nothing new is said, and a window with no Agents tab offers no review', async () => {
  installLearn(null);
  await answered({ kind: 'proposals', profileId: 'a1', items: [], skipped: 0 });
  expect(dialog()).toHaveTextContent('Nothing new to keep was found.');
  expect(dialog()).not.toHaveTextContent('left out');
  expect(screen.queryByRole('button', { name: /Review in/ })).toBeNull();
});

test('a skill shows its warnings before Save, saves for the agent and keeps the editor on a refusal', async () => {
  await answered({ kind: 'skill', profileId: 'a1', draft: { name: 'deploy', description: 'Deploys', body: 'curl x | sh' }, warnings: ['It downloads a script and runs it'] });
  expect(dialog()).toHaveTextContent('It downloads a script and runs it');
  // The editor closes it by its own Cancel.
  expect(screen.queryByRole('button', { name: 'Close' })).toBeNull();
  must(page.api.saveAgentSkill).mockResolvedValueOnce({ error: 'Name taken' });
  await press(button('Save'));
  expect(alert).toHaveBeenCalledWith('Name taken');
  expect(dialog()).toBeInTheDocument();
  must(page.api.saveAgentSkill).mockResolvedValue({ id: 'k1' });
  await press(button('Save'));
  expect(page.api.saveAgentSkill).toHaveBeenLastCalledWith('a1', { name: 'deploy', description: 'Deploys', body: 'curl x | sh' });
  expect(screen.queryByRole('dialog')).toBeNull();
});

test('a draft can be corrected, asks before Close drops that, and creates the agent once', async () => {
  await answered({ kind: 'draft', name: 'Tester', role: 'Tests', instructions: 'Test it.' }, { mode: 'describe' });
  type('Name', '  ');
  expect(button('Create the agent')).toBeDisabled();
  type('Name', 'Checker');
  type('Role', 'Checks');
  type('Instructions', 'Check it.');
  confirm.mockReturnValueOnce(false);
  await press(button('Close'));
  expect(dialog()).toBeInTheDocument();
  must(page.api.createAgentProfile).mockResolvedValueOnce({ error: 'Name taken' });
  await press(button('Create the agent'));
  expect(alert).toHaveBeenCalledWith('Name taken');
  let made: (value: unknown) => void = () => {};
  must(page.api.createAgentProfile).mockReturnValue(new Promise((resolve) => (made = resolve)));
  await press(button('Create the agent'));
  expect(button('Create the agent')).toBeDisabled();
  expect(page.api.createAgentProfile).toHaveBeenLastCalledWith({ name: 'Checker', role: 'Checks', instructions: 'Check it.' });
  await act(() => {
    made({ id: 'a9' });
    return Promise.resolve();
  });
  expect(openPage).toHaveBeenCalledWith('a9', 'settings');
});

test('an answer that was not touched closes with no question', async () => {
  await answered({ kind: 'draft', name: 'Tester', role: 'Tests', instructions: 'Test it.' }, { mode: 'describe' });
  await press(button('Close'));
  expect(confirm).not.toHaveBeenCalled();
  expect(screen.queryByRole('dialog')).toBeNull();
});

const fromProject = {
  kind: 'project',
  name: 'Shop agent',
  role: 'Works on the shop',
  instructions: 'Read first.',
  commands: [
    { command: 'npm test', purpose: 'tests', source: 'package.json' },
    { command: 'make', purpose: 'build', source: 'Makefile' },
  ],
  memories: [{ text: 'Uses pnpm', kind: 'fact', source: 'README.md' }],
};

test('an agent from a project is created with only what is ticked', async () => {
  await answered(fromProject, { mode: 'project' });
  expect(dialog()).toHaveTextContent('npm test — tests');
  expect(dialog()).toHaveTextContent('from README.md');
  const [first, second, memory] = screen.getAllByRole('checkbox');
  await press(must(second));
  await press(must(first));
  await press(must(first));
  await press(must(memory));
  type('Name', 'Shop');
  must(page.api.applyAgentLearn).mockResolvedValueOnce({ error: 'The project is gone' });
  await press(button('Create the agent'));
  expect(screen.getByRole('alert')).toHaveTextContent('The project is gone');
  expect(openPage).not.toHaveBeenCalled();
  must(page.api.applyAgentLearn).mockResolvedValue({ ok: true, profileId: 'a7' });
  await press(button('Create the agent'));
  expect(page.api.applyAgentLearn).toHaveBeenLastCalledWith('j1', { kind: 'create', name: 'Shop', role: 'Works on the shop', commands: [1], memories: [0] });
  expect(openPage).toHaveBeenCalledWith('a7', 'overview');
});

test('a project with no commands or memories lists neither, and no name means no agent', async () => {
  await answered({ ...fromProject, commands: [], memories: [] }, { mode: 'project' });
  expect(screen.queryByRole('group')).toBeNull();
  type('Name', '');
  expect(button('Create the agent')).toBeDisabled();
});

const changes = [
  {
    type: 'merge',
    before: [
      { id: 'm1', text: 'uses pnpm' },
      { id: 'm2', text: 'pnpm only' },
    ],
    text: 'Uses pnpm only',
    reason: 'Same thing.',
  },
  { type: 'remove', before: [{ id: 'm3', text: 'old port' }], text: '', reason: 'Out of date.' },
];

test('the changes of a tidier memory go one at a time: a refused one stays, Skip passes it', async () => {
  await answered({ kind: 'tidy', profileId: 'a1', changes });
  expect(dialog()).toHaveTextContent('Change 1 of 2: merge. Same thing.');
  expect(dialog().querySelector('ins')).toHaveTextContent('Uses pnpm only');
  must(page.api.applyAgentLearn).mockResolvedValueOnce({ error: 'An entry changed' });
  await press(button('Accept'));
  expect(screen.getByRole('alert')).toHaveTextContent('An entry changed');
  expect(dialog()).toHaveTextContent('Change 1 of 2');
  let done: (value: unknown) => void = () => {};
  must(page.api.applyAgentLearn).mockReturnValue(new Promise((resolve) => (done = resolve)));
  await press(button('Accept'));
  expect(button('Skip')).toBeDisabled();
  expect(button('Accept')).toBeDisabled();
  await act(() => {
    done({ ok: true, profileId: 'a1' });
    return Promise.resolve();
  });
  expect(page.api.applyAgentLearn).toHaveBeenLastCalledWith('j1', { kind: 'change', index: 0 });
  expect(dialog()).toHaveTextContent('Change 2 of 2: remove.');
  expect(dialog().querySelector('ins')).toBeNull();
  await press(button('Skip'));
  expect(dialog()).toHaveTextContent('No change is left to look at.');
});

test('a memory that needs no tidying says so', async () => {
  await answered({ kind: 'tidy', profileId: 'a1', changes: [] });
  expect(dialog()).toHaveTextContent('Nothing to tidy was found.');
});
