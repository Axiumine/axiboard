// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Exporting an agent: every file and what was taken out is shown first, the memory only when asked, and the save writes
// exactly what was shown.
import { act, fireEvent, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import type { MockInstance } from 'vitest';

import { fakeApi, type FakeApi } from '../../../../testing/agent-page-kit';
import { must } from '../../../../testing/must';
import { openExportDialog } from './ExportDialog';

let page: FakeApi;
let alert: MockInstance;

const preview = (hash: string, over: Record<string, unknown> = {}) => ({ hash, files: [{ path: 'agent.json', text: '{}' }], removed: [], leftOut: [], ...over });

beforeEach(() => {
  page = fakeApi();
  alert = vi.spyOn(window, 'alert').mockImplementation(() => {});
});

afterEach(async () => {
  const cancel = screen.queryByRole('button', { name: 'Cancel' });
  if (cancel) await press(cancel);
  document.body.innerHTML = '';
  vi.restoreAllMocks();
});

const press = async (element: Element): Promise<void> => {
  await act(() => {
    fireEvent.click(element);
    return Promise.resolve();
  });
};
const button = (name: string | RegExp): HTMLElement => screen.getByRole('button', { name });
const memory = (): HTMLElement => screen.getByRole('checkbox', { name: 'Include the memory that holds everywhere' });

async function open(): Promise<HTMLElement> {
  await act(() => {
    openExportDialog({ id: 'a1', name: 'Reviewer' });
    return Promise.resolve();
  });
  return screen.getByRole('dialog');
}

test('nothing can be saved while the folder is read, and the memory is not in it unless asked', async () => {
  must(page.api.previewAgentExport).mockReturnValue(new Promise(() => {}));
  const dialog = await open();
  expect(dialog).toHaveTextContent('Export "Reviewer"');
  expect(dialog).toHaveTextContent('Reading…');
  await press(button('Save…'));
  expect(page.api.saveAgentExport).not.toHaveBeenCalled();
  expect(page.api.previewAgentExport).toHaveBeenCalledWith('a1', false);
});

test('what was taken out and left out is listed; with nothing taken out it says to read the files', async () => {
  must(page.api.previewAgentExport).mockImplementation((_id, withMemory) => Promise.resolve(withMemory ? preview('h2', { removed: [{ file: 'memory.md', what: 'a token', count: 2 }], leftOut: ['The account'] }) : preview('h1')));
  const dialog = await open();
  expect(dialog).toHaveTextContent('No secret, path or address was found.');
  expect(dialog).toHaveTextContent('agent.json');
  await press(memory());
  expect(page.api.previewAgentExport).toHaveBeenLastCalledWith('a1', true);
  expect(dialog).toHaveTextContent('Taken out');
  expect(dialog).toHaveTextContent('memory.md: a token (2)');
  expect(dialog).toHaveTextContent('Not in the folder');
  expect(dialog).toHaveTextContent('The account');
});

test('the save writes what was shown: a refusal stays, a canceled folder keeps the dialog, a saved one says where', async () => {
  must(page.api.previewAgentExport).mockResolvedValue(preview('h1'));
  const dialog = await open();
  must(page.api.saveAgentExport).mockResolvedValueOnce({ error: 'The agent changed' });
  await press(button('Save…'));
  expect(dialog).toHaveTextContent('The agent changed');
  must(page.api.saveAgentExport).mockResolvedValueOnce({ canceled: true });
  await press(button('Save…'));
  expect(screen.getByRole('dialog')).toBeInTheDocument();
  must(page.api.saveAgentExport).mockResolvedValue({ ok: true, folder: '/work/out' });
  await press(button('Save…'));
  expect(page.api.saveAgentExport).toHaveBeenLastCalledWith('a1', false, 'h1');
  expect(alert).toHaveBeenCalledWith('Exported to /work/out');
  expect(screen.queryByRole('dialog')).toBeNull();
});

test('a preview that is refused or fails is told and cannot be saved', async () => {
  must(page.api.previewAgentExport).mockImplementation((_id, withMemory) => (withMemory ? Promise.reject(new Error('channel closed')) : Promise.resolve({ error: 'This agent is gone' })));
  const dialog = await open();
  expect(dialog).toHaveTextContent('This agent is gone');
  expect(dialog).not.toHaveTextContent('Reading…');
  await press(memory());
  expect(dialog).toHaveTextContent('channel closed');
  await press(button('Save…'));
  expect(page.api.saveAgentExport).not.toHaveBeenCalled();
});

test('a late preview of the choice left behind is dropped, a refusal or a failure too', async () => {
  const reads: { resolve: (value: unknown) => void; reject: (reason: unknown) => void }[] = [];
  must(page.api.previewAgentExport).mockImplementation(() => new Promise((resolve, reject) => reads.push({ resolve, reject })));
  const dialog = await open();
  await press(memory());
  await press(memory());
  const current = must(reads.pop());
  await act(() => {
    current.resolve(preview('h3', { leftOut: ['the current one'] }));
    return Promise.resolve();
  });
  await act(() => {
    for (const [at, old] of reads.entries()) {
      if (at % 2) old.reject(new Error('old failure'));
      else old.resolve(preview('h1', { leftOut: ['the old one'] }));
    }
    return Promise.resolve();
  });
  expect(dialog).toHaveTextContent('the current one');
  expect(dialog).not.toHaveTextContent('the old one');
  expect(dialog).not.toHaveTextContent('old failure');
});

test('all of it is a choice of its own, with its note, and is saved as that', async () => {
  must(page.api.previewAgentExport).mockImplementation((_id, scope) => Promise.resolve(preview(scope === 'all' ? 'whole' : 'h1')));
  const dialog = await open();
  const group = screen.getByRole('radiogroup', { name: 'What goes in the folder' });
  expect(group).toHaveTextContent('Paths, addresses, emails and secrets are taken out.');
  expect(group).toHaveTextContent('Only secrets are taken out: keep it for yourself.');
  expect(screen.getByRole('radio', { name: /A copy to share/ })).toBeChecked();
  await press(screen.getByRole('radio', { name: /All of it/ }));
  expect(page.api.previewAgentExport).toHaveBeenLastCalledWith('a1', 'all');
  expect(screen.queryByRole('checkbox', { name: 'Include the memory that holds everywhere' })).toBeNull();
  expect(dialog).toHaveTextContent('No secret was found.');
  must(page.api.saveAgentExport).mockResolvedValue({ canceled: true });
  await press(button('Save…'));
  expect(page.api.saveAgentExport).toHaveBeenLastCalledWith('a1', 'all', 'whole');
  await press(screen.getByRole('radio', { name: /A copy to share/ }));
  expect(page.api.previewAgentExport).toHaveBeenLastCalledWith('a1', false);
});
