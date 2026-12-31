// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Importing an agent or a subagent: nothing is made before what would be made has been shown, only that is imported, and
// every refusal of the format is told.
import { act, fireEvent, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';

vi.mock('./agents-page', () => ({ openAgentPage: vi.fn() }));

import { fakeApi, project, type FakeApi } from '../../../../testing/agent-page-kit';
import { must } from '../../../../testing/must';
import { app } from '../../app/shell/state';
import { openAgentPage } from './agents-page';
import { openImportDialog } from './ImportDialog';

let page: FakeApi;

const preview = (over: Record<string, unknown> = {}) => ({
  token: 't1',
  name: 'Reviewer',
  role: 'Reads changes',
  cli: 'claude',
  model: 'opus',
  effort: 'high',
  files: [{ path: 'agent.json', text: '{"name":"Reviewer"}' }],
  warnings: ['A skill downloads a script'],
  notes: ['Permissions are not taken'],
  ...over,
});

beforeEach(() => {
  page = fakeApi();
  app.cachedProjectTree = { projects: [project('p1', 'Fernwood Shop')] };
  vi.mocked(openAgentPage).mockClear();
});

afterEach(async () => {
  const cancel = screen.queryByRole('button', { name: 'Cancel' });
  if (cancel) await press(cancel);
  document.body.innerHTML = '';
});

const flush = (): Promise<void> => act(async () => {});
const press = async (element: Element): Promise<void> => {
  await act(() => {
    fireEvent.click(element);
    return Promise.resolve();
  });
};
const button = (name: string | RegExp): HTMLElement => screen.getByRole('button', { name });
const FOLDER = 'Choose an exported agent’s folder…';

async function open(): Promise<HTMLElement> {
  openImportDialog();
  await flush();
  return screen.getByRole('dialog');
}

test('nothing can be imported before something was read, and a canceled choice reads nothing', async () => {
  must(page.api.pickAgentImport).mockResolvedValue({ canceled: true });
  await open();
  await press(button('Import'));
  await press(button(FOLDER));
  await press(button('Choose a subagent file…'));
  expect(page.api.pickAgentImport?.mock.calls).toEqual([['folder'], ['file']]);
  expect(page.api.importAgent).not.toHaveBeenCalled();
  expect(screen.queryByRole('alert', { name: '' })?.textContent ?? '').toBe('');
});

test('a refusal or a failure of the read is told, and the next choice clears it', async () => {
  const dialog = await open();
  must(page.api.pickAgentImport).mockResolvedValueOnce({ error: 'The folder has a symbolic link' });
  await press(button(FOLDER));
  expect(dialog).toHaveTextContent('The folder has a symbolic link');
  must(page.api.pickAgentImport).mockRejectedValueOnce(new Error('Too large'));
  await press(button(FOLDER));
  expect(dialog).toHaveTextContent('Too large');
  must(page.api.pickAgentImport).mockResolvedValueOnce({ canceled: true });
  await press(button(FOLDER));
  expect(dialog).not.toHaveTextContent('Too large');
});

test('what would be made is shown with its warnings, can be chosen again, and only that token is imported', async () => {
  const dialog = await open();
  must(page.api.pickAgentImport).mockResolvedValueOnce(preview());
  await press(button(FOLDER));
  expect(dialog).toHaveTextContent('Claude Code · opus · high');
  expect(dialog).toHaveTextContent('Look at this before approving');
  expect(dialog).toHaveTextContent('A skill downloads a script');
  expect(dialog).toHaveTextContent('Permissions are not taken');
  expect(dialog).toHaveTextContent('agent.json');
  expect(dialog).toHaveTextContent('It comes not approved');
  await press(button('Choose another'));
  must(page.api.pickAgentImport).mockResolvedValueOnce(preview({ token: 't2', model: '', effort: '', cli: 'codex', warnings: [], notes: [] }));
  await press(button(FOLDER));
  expect(dialog).toHaveTextContent('Codex · default model');
  expect(dialog).not.toHaveTextContent('Look at this');
  expect(dialog).not.toHaveTextContent('Notes');
  must(page.api.importAgent).mockResolvedValueOnce({ error: 'The folder changed' });
  await press(button('Import'));
  expect(dialog).toHaveTextContent('The folder changed');
  must(page.api.importAgent).mockResolvedValue({ id: 'a9' });
  await press(button('Import'));
  expect(page.api.importAgent).toHaveBeenLastCalledWith('t2', false);
  expect(page.api.getAgentProfiles).toHaveBeenCalled();
  expect(openAgentPage).toHaveBeenCalledWith('a9', 'overview');
  expect(screen.queryByRole('dialog')).toBeNull();
});

test('a subagent of a project is listed and read by its path', async () => {
  const dialog = await open();
  must(page.api.getImportableSubagents).mockResolvedValue([{ path: '/work/p1/.claude/agents/tester.md', name: 'tester', description: 'Runs tests', source: 'Fernwood Shop' }]);
  must(page.api.readImportableSubagent).mockResolvedValue(preview({ name: 'tester' }));
  await act(() => {
    fireEvent.change(screen.getByLabelText('Subagents of the project'), { target: { value: 'p1' } });
    return Promise.resolve();
  });
  expect(page.api.getImportableSubagents).toHaveBeenCalledWith('p1');
  await press(button(/Runs tests/));
  expect(page.api.readImportableSubagent).toHaveBeenCalledWith('/work/p1/.claude/agents/tester.md');
  expect(dialog).toHaveTextContent('tester');
});

test('a project with no subagent says so', async () => {
  const dialog = await open();
  must(page.api.getImportableSubagents).mockResolvedValue([]);
  await act(() => {
    fireEvent.change(screen.getByLabelText('Subagents of the project'), { target: { value: 'p1' } });
    return Promise.resolve();
  });
  expect(dialog).toHaveTextContent('No subagent found in .claude/agents of this project.');
});

test('only a complete export can come back as it was, which is off until ticked and forgotten with another choice', async () => {
  const dialog = await open();
  const back = (): HTMLElement | null => screen.queryByRole('checkbox', { name: /Bring it back as it was/ });
  must(page.api.pickAgentImport).mockResolvedValueOnce(preview());
  await press(button(FOLDER));
  expect(back()).toBeNull();
  await press(button('Choose another'));
  must(page.api.pickAgentImport).mockResolvedValue(preview({ isWhole: true }));
  await press(button(FOLDER));
  expect(back()).not.toBeChecked();
  expect(dialog).toHaveTextContent('It comes not approved');
  await press(must(back()));
  expect(dialog).not.toHaveTextContent('It comes not approved');
  await press(button('Choose another'));
  await press(button(FOLDER));
  expect(back()).not.toBeChecked();
  await press(must(back()));
  must(page.api.importAgent).mockResolvedValue({ id: 'a9' });
  await press(button('Import'));
  expect(page.api.importAgent).toHaveBeenLastCalledWith('t1', true);
});
