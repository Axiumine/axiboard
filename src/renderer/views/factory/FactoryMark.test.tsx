// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, test, vi } from 'vitest';
import { FactoryMark, RowFactoryMark } from './FactoryMark';
import type { FactoryProject } from './marks';
import { makeItem, makeJob } from './factory.scenarios';
import { installApi, restoreApi, stateOf } from './panels.scenarios';

vi.mock('../../ui/overlay-target', () => ({ alertOnTarget: vi.fn() }));

afterEach(() => {
  restoreApi();
  vi.restoreAllMocks();
});

const project = (over: Partial<FactoryProject> = {}): FactoryProject => ({ enabled: true, marks: new Set(), jobs: [], defaultFolder: null, ...over });

describe('FactoryMark', () => {
  test('a job ready with no pull request is called Branch ready on the row', () => {
    const jobs = [makeJob({ stage: 'pr-ready', item: makeItem({ key: 'todo:1' }) })];
    const { container } = render(<FactoryMark projectId="p1" itemKey="todo:1" factory={project({ jobs })} />);
    expect(container.querySelector('.fx-mark-chip')?.textContent).toBe('Branch ready');
    expect(container.querySelector('.fx-mark-chip')?.getAttribute('title')).toBe('The factory works on this: Branch ready');
  });

  test('renders nothing while the factory is unknown or off', () => {
    const { container, rerender } = render(<FactoryMark projectId="p1" itemKey="todo:1" factory={null} />);
    expect(container.innerHTML).toBe('');
    rerender(<FactoryMark projectId="p1" itemKey="todo:1" factory={project({ enabled: false })} />);
    expect(container.innerHTML).toBe('');
  });

  test('an unmarked item offers to mark it, and a click marks it without reaching the row', async () => {
    const api = installApi({ factoryAction: vi.fn().mockResolvedValue({ ok: true }) });
    const onRow = vi.fn();
    render(
      <div onClick={onRow}>
        <FactoryMark projectId="p1" itemKey="todo:1" factory={project()} />
      </div>,
    );
    const button = screen.getByTitle('Mark for the factory');
    expect(button.getAttribute('aria-pressed')).toBe('false');
    expect(button.className).toBe('fx-mark');
    expect(button.getAttribute('data-factory-key')).toBe('todo:1');
    fireEvent.click(button);
    await waitFor(() => expect(api.factoryAction).toHaveBeenCalledWith('p1', { op: 'mark', key: 'todo:1', on: true }));
    expect(onRow).not.toHaveBeenCalled();
  });

  test('a marked item says so, and a click unmarks it', async () => {
    const api = installApi({ factoryAction: vi.fn().mockResolvedValue({ ok: true }) });
    render(<FactoryMark projectId="p1" itemKey="plan:7" factory={project({ marks: new Set(['plan:7']) })} />);
    const button = screen.getByTitle('Marked for the factory');
    expect(button.getAttribute('aria-pressed')).toBe('true');
    expect(button.className).toBe('fx-mark on');
    fireEvent.click(button);
    await waitFor(() => expect(api.factoryAction).toHaveBeenCalledWith('p1', { op: 'mark', key: 'plan:7', on: false }));
  });

  test('an item a job works on shows the stage of the job, not the toggle', () => {
    const job = makeJob({ stage: 'review', item: makeItem({ key: 'todo:1' }) });
    render(<FactoryMark projectId="p1" itemKey="todo:1" factory={project({ jobs: [job], marks: new Set(['todo:1']) })} />);
    expect(screen.getByText('Review').className).toBe('fx-mark-chip');
    expect(screen.queryByRole('button')).toBeNull();
  });

  test('a job that is over, or one of another item, leaves the toggle', () => {
    const jobs = [makeJob({ stage: 'merged' }), makeJob({ stage: 'rejected' }), makeJob({ stage: 'stopped' }), makeJob({ stage: 'build', item: makeItem({ key: 'todo:2' }) })];
    render(<FactoryMark projectId="p1" itemKey="todo:1" factory={project({ jobs })} />);
    expect(screen.getByTitle('Mark for the factory')).toBeTruthy();
  });
});

describe('RowFactoryMark', () => {
  test('reads the factory of the project and keys the item by its source and id', async () => {
    installApi({ getFactoryState: vi.fn().mockResolvedValue(stateOf({ marks: ['todo:5'] }, { enabled: true })), onFactoryChanged: vi.fn() });
    render(<RowFactoryMark projectId="p-row" source="todo" id="5" />);
    const button = await screen.findByTitle('Marked for the factory');
    expect(button.getAttribute('data-factory-key')).toBe('todo:5');
  });

  test('an entry with no id has no mark', async () => {
    const getFactoryState = vi.fn().mockResolvedValue(stateOf({}, { enabled: true }));
    installApi({ getFactoryState, onFactoryChanged: vi.fn() });
    const { container } = render(<RowFactoryMark projectId="p-noid" source="plan" id={undefined} />);
    await waitFor(() => expect(getFactoryState).toHaveBeenCalled());
    expect(container.innerHTML).toBe('');
  });
});
