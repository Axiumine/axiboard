// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Board / Gantt switch of the Factory tab.
import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import type { FactoryState } from '../../../common/factory/types';
import type { PProject } from '../projects/types';
import { makeJob } from './factory.scenarios';
import { FactoryTab } from './FactoryTab';
import { installApi, restoreApi, stateOf } from './panels.scenarios';
import { resetTabState } from './tab-state';

vi.mock('./ConsentDialog', () => ({ showConsentDialog: vi.fn() }));
vi.mock('./QueuePicker', () => ({ showQueuePicker: vi.fn() }));
vi.mock('./page-deps', () => ({ factoryInFront: vi.fn().mockReturnValue(true) }));

const project = { id: 'p1', name: 'Shop', root: '/work', sessions: [], folders: [{ path: '/work/app' }] } as PProject;
let body: HTMLElement;

function setup(state: FactoryState): ReturnType<typeof render> {
  const api = {
    getFactoryState: vi.fn().mockResolvedValue(state),
    onFactoryChanged: vi.fn(() => () => undefined),
    readFactoryJobFile: vi.fn().mockResolvedValue({ names: [], text: null }),
    getProjectGitStatus: vi.fn().mockResolvedValue({ ok: true, byPath: {} }),
  };
  installApi(api);
  return render(<FactoryTab project={project} body={body} />);
}

const enabled = (settings: object = {}): FactoryState => stateOf({ jobs: [makeJob()] }, { enabled: true, ...settings });

beforeEach(() => {
  body = document.createElement('div');
  document.body.append(body);
});

afterEach(() => {
  resetTabState();
  restoreApi();
  body.remove();
});

describe('the Board / Gantt switch', () => {
  test('shows the board first, and Gantt replaces it until Board is chosen again', async () => {
    const { container } = setup(enabled());
    const board = await screen.findByRole('button', { name: 'Board' });
    expect(board.getAttribute('aria-pressed')).toBe('true');
    expect(container.querySelector('.fx-board')).not.toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Gantt' }));
    expect(screen.getByRole('button', { name: 'Gantt' }).getAttribute('aria-pressed')).toBe('true');
    expect(container.querySelector('.fx-board')).toBeNull();
    expect(container.querySelector('.fx-gantt')).not.toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Board' }));
    expect(container.querySelector('.fx-board')).not.toBeNull();
    expect(container.querySelector('.fx-gantt')).toBeNull();
  });

  test('the choice is kept when the page draws the tab again', async () => {
    const first = setup(enabled());
    fireEvent.click(await screen.findByRole('button', { name: 'Gantt' }));
    first.unmount();
    const second = setup(enabled());
    await screen.findByRole('button', { name: 'Gantt' });
    expect(second.container.querySelector('.fx-gantt')).not.toBeNull();
  });

  test('a row of the Gantt view opens the job in the drawer', async () => {
    setup(enabled());
    fireEvent.click(await screen.findByRole('button', { name: 'Gantt' }));
    fireEvent.click(screen.getByText('Export CSV'));
    expect(await screen.findByRole('complementary', { name: 'Export CSV' })).toBeTruthy();
  });

  test('is not there when the settings turn the Gantt view off, and the board stays even if Gantt was chosen', async () => {
    const first = setup(enabled());
    fireEvent.click(await screen.findByRole('button', { name: 'Gantt' }));
    first.unmount();
    const { container } = setup(enabled({ gantt: false }));
    await screen.findByText('Run the queue');
    expect(screen.queryByRole('button', { name: 'Gantt' })).toBeNull();
    expect(container.querySelector('.fx-board')).not.toBeNull();
    expect(container.querySelector('.fx-gantt')).toBeNull();
  });

  test('is there when the setting is on', async () => {
    setup(enabled({ gantt: true }));
    expect(await screen.findByRole('button', { name: 'Gantt' })).toBeTruthy();
  });
});
