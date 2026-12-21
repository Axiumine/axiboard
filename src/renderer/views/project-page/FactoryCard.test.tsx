// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, test, vi } from 'vitest';

const shell = vi.hoisted(() => ({ showProjectTab: vi.fn() }));
vi.mock('./shell-calls', () => ({ own: shell }));

import { makeJob } from '../factory/factory.scenarios';
import { installApi, restoreApi, stateOf } from '../factory/panels.scenarios';
import { FactoryCard } from './FactoryCard';
import type { ShellProject } from './shell-state';
import { partly } from '../../../../testing/stand-in';

afterEach(() => {
  restoreApi();
  shell.showProjectTab.mockReset();
});

const projectOf = (id: string): ShellProject => partly<ShellProject>({ id, name: 'Shop' });

function show(id: string, state: ReturnType<typeof stateOf>): ShellProject {
  installApi({ getFactoryState: vi.fn().mockResolvedValue(state), onFactoryChanged: vi.fn(() => () => undefined) });
  const project = projectOf(id);
  render(<FactoryCard project={project} />);
  return project;
}

describe('FactoryCard', () => {
  test('says how many jobs need the user and how many pull requests are ready; a click opens the Factory tab', async () => {
    const jobs = [
      makeJob({ id: 'a', stage: 'needs-info' }), makeJob({ id: 'b', stage: 'needs-human' }),
      makeJob({ id: 'c', stage: 'pr-ready' }), makeJob({ id: 'd', stage: 'build' }),
    ];
    const project = show('card-on', stateOf({ jobs }, { enabled: true }));
    const button = await screen.findByRole('button', { name: 'Factory: 2 need you, 1 ready' });
    fireEvent.click(button);
    expect(shell.showProjectTab).toHaveBeenCalledWith(project, 'factory');
  });

  test('is hidden while the factory is off for the project', async () => {
    const { container } = render(<span />);
    show('card-off', stateOf({}, { enabled: false }));
    await waitFor(() => expect(window.api.getFactoryState).toHaveBeenCalled());
    await act(async () => { await new Promise(resolve => setTimeout(resolve, 0)); });
    expect(screen.queryByRole('button', { name: /Factory:/ })).toBeNull();
    expect(container.textContent).toBe('');
  });

  test('is hidden while the state is read, and when the window has no factory', () => {
    installApi({});
    render(<FactoryCard project={projectOf('card-none')} />);
    expect(screen.queryByRole('button')).toBeNull();
  });
});
