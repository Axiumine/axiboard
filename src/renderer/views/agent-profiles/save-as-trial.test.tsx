// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Save as a trial for…: the agent is picked, main fills the case in, and it opens on that agent's Trials tab of the
// main window, never over a case being written without a yes.
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import type { MockInstance } from 'vitest';

vi.mock('./agents-page', () => ({ openAgentPage: vi.fn(), pickAgent: vi.fn() }));

import { agentRow, fakeApi, type FakeApi } from '../../../../testing/agent-page-kit';
import { must } from '../../../../testing/must';
import { setProjectWindowInfo, setSessionWindowInfo } from '../../app/shell/window-mode';
import { closeContextMenu } from '../../ui/context-menu';
import { openAgentPage } from './agents-page';
import { agentsData } from './agents-view-state';
import { openTrialDraft, SaveAsTrialButton } from './save-as-trial';
import { BLANK_CASE } from '../../../../shared/src/agents-away-trials';
import { editedCase } from './trials-reads';

let page: FakeApi;
let alert: MockInstance<typeof window.alert>;

const request = { projectId: 'p1', folder: '/work/p1', head: 'abc', title: 'Cart' };
const draft = { ...BLANK_CASE, name: 'Cart', projectId: 'p1' };
const rows = [agentRow({ id: 'a1', name: 'Reviewer' }), agentRow({ id: 'a2', name: 'Old', status: 'archived' })];

/** `run` inside act, with what it starts on the promises let through. */
const later = (run: () => unknown): Promise<void> =>
  act(async () => {
    run();
    await Promise.resolve();
  });

beforeEach(() => {
  page = fakeApi();
  must(page.api.draftAgentTrial).mockResolvedValue(draft);
  alert = vi.spyOn(window, 'alert').mockImplementation(() => {});
  agentsData.set({ status: 'ready', rows, error: '' });
  editedCase.set(null);
  setProjectWindowInfo(null);
  setSessionWindowInfo(null);
  vi.mocked(openAgentPage).mockClear();
});

afterEach(() => {
  closeContextMenu();
  cleanup();
  setProjectWindowInfo(null);
  setSessionWindowInfo(null);
  vi.restoreAllMocks();
});

const click = async (element: Element): Promise<void> => {
  await later(() => {
    fireEvent.click(element);
  });
};
const offered = (): (string | null)[] => [...document.querySelectorAll('.ctx-label')].map((node) => node.textContent);
const pickFirst = async (): Promise<void> => {
  render(<SaveAsTrialButton request={request} />);
  await click(screen.getByRole('button'));
  await click(must(document.querySelector('.ctx-item')));
};

test('the active agents are offered, and the case opens filled in and not saved on the one picked', async () => {
  render(<SaveAsTrialButton request={request} />);
  await click(screen.getByRole('button', { name: 'Save as a trial for…' }));
  expect(offered()).toEqual(['Reviewer']);
  await click(must(document.querySelector('.ctx-item')));
  expect(must(page.api.draftAgentTrial)).toHaveBeenCalledWith(request);
  expect(editedCase.get()).toEqual({ agentId: 'a1', draft });
  expect(openAgentPage).toHaveBeenCalledWith('a1', 'trials');
  expect(must(page.api.saveAgentTrial)).not.toHaveBeenCalled();
});

test('the agents are read first when the list was never read, and with none the user is told', async () => {
  agentsData.set({ status: 'loading', rows: [], error: '' });
  must(page.api.getAgentProfiles).mockResolvedValue([rows[1]]);
  render(<SaveAsTrialButton request={request} />);
  await click(screen.getByRole('button'));
  expect(alert).toHaveBeenCalledWith('Create an agent first: a trial is a case of an agent.');
  expect(offered()).toEqual([]);
});

test('a draft main refuses opens nothing', async () => {
  must(page.api.draftAgentTrial).mockResolvedValue({ error: 'No parent commit.' });
  await pickFirst();
  expect(alert).toHaveBeenCalledWith('No parent commit.');
  expect(editedCase.get()).toBeNull();
  expect(openAgentPage).not.toHaveBeenCalled();
});

test('a project’s window hands the case to the main window and keeps none', async () => {
  setProjectWindowInfo({ projectId: 'p1' });
  await pickFirst();
  expect(must(page.api.runInMainWindow)).toHaveBeenCalledWith('openTrialDraft', ['a1', draft]);
  expect(editedCase.get()).toBeNull();
  expect(openAgentPage).not.toHaveBeenCalled();
});

test('a session’s window, which has no agent pages, has no button', () => {
  setSessionWindowInfo({ sessionId: 's1' });
  const view = render(<SaveAsTrialButton request={request} />);
  expect(view.container.textContent).toBe('');
});

test('a case being written is not replaced without a yes', () => {
  editedCase.set({ agentId: 'a1', draft: { ...BLANK_CASE, name: 'mine' } });
  vi.spyOn(window, 'confirm').mockReturnValue(false);
  openTrialDraft('a1', draft);
  expect(editedCase.get()?.draft.name).toBe('mine');
  expect(openAgentPage).not.toHaveBeenCalled();
});
