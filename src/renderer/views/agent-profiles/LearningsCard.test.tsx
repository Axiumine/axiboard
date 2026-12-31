// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// "From its sessions": what was counted, and the note it proposes, which is only a proposal to look at in Memory.
import { act, fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, expect, test, vi } from 'vitest';

vi.mock('./agents-page', () => ({ pickAgent: vi.fn() }));

import { agent, fakeApi, project, type FakeApi } from '../../../../testing/agent-page-kit';
import { must } from '../../../../testing/must';
import { app } from '../../app/shell/state';
import { pickAgent } from './agents-page';
import { LearningsCard } from './LearningsCard';

let page: FakeApi;
const long = `npm run ${'x'.repeat(100)}`;
const learnings = [
  { kind: 'failed-command', subject: long, detail: 'failed 4 times', projectId: 'p1', noted: false },
  { kind: 'failed-command', subject: 'make', detail: 'failed 3 times', projectId: 'p1', noted: true },
];

beforeEach(() => {
  page = fakeApi();
  app.cachedProjectTreeAll = { projects: [project('p1', 'Fernwood Shop')] };
  vi.mocked(pickAgent).mockClear();
});

async function show(): Promise<void> {
  render(<LearningsCard agent={agent()} />);
  await act(async () => {});
}

test('with nothing counted there is no card', async () => {
  must(page.api.getAgentLearnings).mockResolvedValue([]);
  await show();
  expect(screen.queryByText('From its sessions')).toBeNull();
});

test('a note is proposed once asked, then shown in Memory; a refusal stays on the Overview', async () => {
  must(page.api.getAgentLearnings).mockResolvedValue(learnings);
  vi.spyOn(window, 'alert').mockImplementation(() => {});
  await show();
  expect(screen.getByTitle(long).textContent).toHaveLength(80);
  expect(screen.getByText('failed 3 times · Fernwood Shop')).toBeInTheDocument();
  expect(screen.getByText('noted')).toBeInTheDocument();
  expect(page.api.proposeAgentNote).not.toHaveBeenCalled();
  const propose = screen.getByRole('button', { name: 'Propose a note' });
  must(page.api.proposeAgentNote).mockResolvedValueOnce({ error: 'Has it already' });
  await act(() => {
    fireEvent.click(propose);
    return Promise.resolve();
  });
  expect(page.api.proposeAgentNote).toHaveBeenCalledWith('a1', { projectId: 'p1', kind: 'failed-command', subject: long });
  expect(pickAgent).not.toHaveBeenCalled();
  must(page.api.proposeAgentNote).mockResolvedValue({ ok: true });
  await act(() => {
    fireEvent.click(propose);
    return Promise.resolve();
  });
  expect(pickAgent).toHaveBeenCalledWith('a1', 'memory');
});
