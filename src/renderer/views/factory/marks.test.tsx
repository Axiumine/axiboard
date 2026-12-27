// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { act, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, test, vi } from 'vitest';
import type { ReactElement } from 'react';

const alerts = vi.hoisted(() => ({ alertOnTarget: vi.fn() }));
vi.mock('../../ui/overlay-target', () => alerts);

import { installApi, restoreApi, stateOf } from './panels.scenarios';
import { actOnFactory, useFactoryProject } from './marks';
import { makeJob } from './factory.scenarios';
import { unchecked } from '../../../../testing/stand-in';

afterEach(() => {
  restoreApi();
  vi.restoreAllMocks();
  alerts.alertOnTarget.mockReset();
});

function Probe({ id }: Readonly<{ id: string }>): ReactElement {
  const factory = useFactoryProject(id);
  if (!factory) return <span>none</span>;
  return <span>{`${factory.enabled ? 'on' : 'off'} ${[...factory.marks].join(',') || '-'} ${factory.jobs.length}`}</span>;
}

/** A fake onFactoryChanged that keeps its callbacks, so a test can fire the event. */
function events() {
  const callbacks = new Set<(id: string) => void>();
  return {
    onFactoryChanged: vi.fn((callback: (id: string) => void) => {
      callbacks.add(callback);
      return () => {
        callbacks.delete(callback);
      };
    }),
    fire: async (id: string) => {
      await act(() => {
        callbacks.forEach((callback) => callback(id));
        return Promise.resolve();
      });
    },
    callbacks,
  };
}

describe('useFactoryProject', () => {
  test('returns the enabled flag, the marks as a set and the jobs once main answered', async () => {
    const getFactoryState = vi.fn().mockResolvedValue(stateOf({ marks: ['todo:1', 'plan:2'], jobs: [makeJob()] }, { enabled: true }));
    installApi({ getFactoryState, ...events() });
    render(<Probe id="p-load" />);
    expect(screen.getByText('none')).toBeTruthy();
    await waitFor(() => expect(screen.getByText('on todo:1,plan:2 1')).toBeTruthy());
    expect(getFactoryState).toHaveBeenCalledWith('p-load');
  });

  test('stays null, and calls nothing, when window.api has no factory (old fakes)', async () => {
    const other = vi.fn();
    installApi(unchecked({ openExternal: other }));
    render(<Probe id="p-none" />);
    await act(async () => {
      await Promise.resolve();
    });
    expect(screen.getByText('none')).toBeTruthy();
    expect(other).not.toHaveBeenCalled();
  });

  test('stays null when there is no window.api at all', async () => {
    restoreApi();
    render(<Probe id="p-noapi" />);
    await act(async () => {
      await Promise.resolve();
    });
    expect(screen.getByText('none')).toBeTruthy();
  });

  test('is null when main answers an error, and when the call throws', async () => {
    const getFactoryState = vi.fn().mockResolvedValueOnce({ error: 'no' }).mockRejectedValueOnce(new Error('down'));
    const api = events();
    installApi({ getFactoryState, ...api });
    render(<Probe id="p-error" />);
    await waitFor(() => expect(getFactoryState).toHaveBeenCalledTimes(1));
    expect(screen.getByText('none')).toBeTruthy();
    await api.fire('p-error');
    await waitFor(() => expect(getFactoryState).toHaveBeenCalledTimes(2));
    expect(screen.getByText('none')).toBeTruthy();
  });

  test('reads again when the project changes, once for rows that hear it together, and not for another project', async () => {
    const getFactoryState = vi
      .fn()
      .mockResolvedValueOnce(stateOf({}, { enabled: true }))
      .mockResolvedValue(stateOf({ marks: ['todo:9'] }, { enabled: true }));
    const api = events();
    installApi({ getFactoryState, ...api });
    render(
      <>
        <Probe id="p-change" />
        <Probe id="p-change" />
        <Probe id="p-change" />
      </>,
    );
    await waitFor(() => expect(screen.getAllByText('on - 0')).toHaveLength(3));
    expect(getFactoryState).toHaveBeenCalledTimes(1);
    await api.fire('other');
    await act(async () => {
      await Promise.resolve();
    });
    expect(getFactoryState).toHaveBeenCalledTimes(1);
    await api.fire('p-change');
    await waitFor(() => expect(screen.getAllByText('on todo:9 0')).toHaveLength(3));
    expect(getFactoryState).toHaveBeenCalledTimes(2);
  });

  test('a change that comes while a read is on its way is read after it', async () => {
    const gate: { release?: (state: ReturnType<typeof stateOf>) => void } = {};
    const getFactoryState = vi
      .fn()
      .mockReturnValueOnce(
        new Promise((resolve) => {
          gate.release = resolve;
        }),
      )
      .mockResolvedValue(stateOf({ marks: ['plan:7'] }, { enabled: true }));
    const api = events();
    installApi({ getFactoryState, ...api });
    render(<Probe id="p-busy" />);
    await waitFor(() => expect(getFactoryState).toHaveBeenCalledTimes(1));
    await api.fire('p-busy');
    await act(async () => {
      await Promise.resolve();
    });
    expect(getFactoryState).toHaveBeenCalledTimes(1);
    await act(async () => {
      gate.release?.(stateOf({}, { enabled: false }));
      await Promise.resolve();
    });
    await waitFor(() => expect(screen.getByText('on plan:7 0')).toBeTruthy());
    expect(getFactoryState).toHaveBeenCalledTimes(2);
  });

  test('stops listening on unmount, and a new mount shows the last answer while it reads again', async () => {
    const getFactoryState = vi.fn().mockResolvedValue(stateOf({ marks: ['todo:3'] }, { enabled: true }));
    const api = events();
    installApi({ getFactoryState, ...api });
    const first = render(<Probe id="p-mount" />);
    await waitFor(() => expect(screen.getByText('on todo:3 0')).toBeTruthy());
    first.unmount();
    expect(api.callbacks.size).toBe(0);
    render(<Probe id="p-mount" />);
    expect(screen.getByText('on todo:3 0')).toBeTruthy();
    await waitFor(() => expect(getFactoryState).toHaveBeenCalledTimes(2));
  });
});

describe('the listener of the changes', () => {
  test('is one for the project however many rows are drawn, starts with the first and stops with the last', async () => {
    const getFactoryState = vi.fn().mockResolvedValue(stateOf({ marks: ['todo:3'] }, { enabled: true }));
    const api = events();
    installApi({ getFactoryState, ...api });
    const rows = render(
      <>
        {Array.from({ length: 40 }, (_, index) => (
          <Probe key={index} id="p-many" />
        ))}
      </>,
    );
    expect(api.onFactoryChanged).toHaveBeenCalledTimes(1);
    expect(api.callbacks.size).toBe(1);
    await waitFor(() => expect(screen.getAllByText('on todo:3 0')).toHaveLength(40));
    rows.unmount();
    expect(api.callbacks.size).toBe(0);
    render(<Probe id="p-many" />);
    expect(api.onFactoryChanged).toHaveBeenCalledTimes(2);
    expect(api.callbacks.size).toBe(1);
  });

  test('each project has its own', () => {
    const getFactoryState = vi.fn().mockResolvedValue(stateOf({}, { enabled: true }));
    const api = events();
    installApi({ getFactoryState, ...api });
    render(
      <>
        <Probe id="p-one" />
        <Probe id="p-two" />
      </>,
    );
    expect(api.callbacks.size).toBe(2);
  });

  test('a row that comes once the window has the factory starts the listening then', async () => {
    restoreApi();
    const none = render(<Probe id="p-late" />);
    const getFactoryState = vi.fn().mockResolvedValue(stateOf({ marks: ['todo:5'] }, { enabled: true }));
    const api = events();
    installApi({ getFactoryState, ...api });
    none.unmount();
    render(<Probe id="p-late" />);
    await waitFor(() => expect(screen.getByText('on todo:5 0')).toBeTruthy());
    expect(api.callbacks.size).toBe(1);
  });
});

describe('actOnFactory', () => {
  test('sends the action and says nothing when main took it', async () => {
    const factoryAction = vi.fn().mockResolvedValue({ ok: true });
    installApi({ factoryAction });
    await actOnFactory('p1', { op: 'mark', key: 'todo:1', on: true });
    expect(factoryAction).toHaveBeenCalledWith('p1', { op: 'mark', key: 'todo:1', on: true });
    expect(alerts.alertOnTarget).not.toHaveBeenCalled();
  });

  test('tells the user the error of main', async () => {
    installApi({ factoryAction: vi.fn().mockResolvedValue({ error: 'Not enabled' }) });
    await actOnFactory('p1', { op: 'enqueue', keys: ['todo:1'] });
    expect(alerts.alertOnTarget).toHaveBeenCalledWith('Not enabled');
  });

  test('tells the user when the call throws', async () => {
    installApi({ factoryAction: vi.fn().mockRejectedValue(new Error('Gone')) });
    await actOnFactory('p1', { op: 'pause', on: true });
    expect(alerts.alertOnTarget).toHaveBeenCalledWith('Gone');
  });
});
