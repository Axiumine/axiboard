// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// "N references no longer valid" of the Activity tab: what it lists, and what a row opens.
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';

vi.mock('../agent-profiles/agents-page', () => ({ openAgentPage: vi.fn() }));

import type { AgentInvalidReference } from '../../../common/ipc/agents-facts-api';
import { setProjectWindowInfo } from '../../app/shell/window-mode';
import { openAgentPage } from '../agent-profiles/agents-page';
import { ReferencesSection } from './ReferencesSection';
import { partly } from '../../../../testing/stand-in';

const getInvalidReferences = vi.fn<(projectId: string) => Promise<AgentInvalidReference[] | { error: string }>>();
const inFile: AgentInvalidReference = { where: 'CLAUDE.md', profileId: null, tab: null, text: 'scripts/gone.sh' };
const inMemory: AgentInvalidReference = { where: 'Memory of Reviewer', profileId: 'a1', tab: 'memory', text: 'src/old.ts' };
const ofAgent: AgentInvalidReference = { where: 'Reviewer', profileId: 'a2', tab: null, text: 'npm run old' };

beforeEach(() => {
  vi.mocked(openAgentPage).mockReset();
  getInvalidReferences.mockReset();
  window.api = partly<typeof window.api>({ getInvalidReferences });
  setProjectWindowInfo(null);
});
afterEach(() => {
  cleanup();
  setProjectWindowInfo(null);
});

const draw = async (): Promise<ReturnType<typeof render>> => {
  const drawn = render(<ReferencesSection projectId="p1" />);
  await act(() => Promise.resolve());
  return drawn;
};
const row = (text: string): HTMLButtonElement => screen.getByRole('button', { name: (name) => name.includes(text) });

describe('references no longer valid', () => {
  test('lists where each one is cited, and a row of an agent opens its page at the tab', async () => {
    getInvalidReferences.mockResolvedValue([inFile, inMemory, ofAgent]);
    await draw();
    expect(getInvalidReferences).toHaveBeenCalledWith('p1');
    expect(screen.getByRole('heading').textContent).toBe('3 references no longer valid');
    expect(row('gone.sh').textContent).toBe('scripts/gone.shCLAUDE.md');
    expect(row('gone.sh').disabled).toBe(true);
    fireEvent.click(row('old.ts'));
    expect(openAgentPage).toHaveBeenLastCalledWith('a1', 'memory');
    fireEvent.click(row('npm run old'));
    expect(openAgentPage).toHaveBeenLastCalledWith('a2', undefined);
  });

  test("a project's own window has no Agents tab: no row opens one", async () => {
    setProjectWindowInfo({ projectId: 'p1' });
    getInvalidReferences.mockResolvedValue([inMemory]);
    await draw();
    expect(screen.getByRole('heading').textContent).toBe('1 reference no longer valid');
    expect(row('old.ts').disabled).toBe(true);
  });

  test('nothing is drawn for none, a refusal or a failure', async () => {
    for (const answer of [() => Promise.resolve([]), () => Promise.resolve({ error: 'busy' }), () => Promise.reject(new Error('closed'))]) {
      getInvalidReferences.mockImplementation(answer);
      const { container, unmount } = await draw();
      expect(container.innerHTML).toBe('');
      unmount();
    }
  });

  test('an answer that comes after the section went is dropped', async () => {
    let answer: (rows: AgentInvalidReference[]) => void = () => {};
    getInvalidReferences.mockReturnValue(
      new Promise((resolve) => {
        answer = resolve;
      }),
    );
    const { container, unmount } = await draw();
    unmount();
    await act(() => {
      answer([inFile]);
      return Promise.resolve();
    });
    expect(container.innerHTML).toBe('');
  });
});
