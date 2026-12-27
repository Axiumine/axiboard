// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { Dashboard } from './Dashboard';
import { installQueueApi, removeQueueApi, settle } from './merge-queue.scenarios';

const h = vi.hoisted(() => {
  class Terminal {
    cols = 90;
    rows = 30;
    written: string[] = [];
    disposed = false;
    opened: HTMLElement | null = null;
    data: (data: string) => void = () => undefined;
    resized: (size: { cols: number; rows: number }) => void = () => undefined;
    constructor() {
      terminals.push(this);
    }
    keys: (event: { key: string; shiftKey: boolean }) => boolean = () => true;
    loadAddon(): void {}
    attachCustomKeyEventHandler(handler: (event: { key: string; shiftKey: boolean }) => boolean): void {
      this.keys = handler;
    }
    open(element: HTMLElement): void {
      this.opened = element;
    }
    write(text: string): void {
      this.written.push(text);
    }
    onData(listener: (data: string) => void): void {
      this.data = listener;
    }
    onResize(listener: (size: { cols: number; rows: number }) => void): void {
      this.resized = listener;
    }
    dispose(): void {
      this.disposed = true;
    }
  }
  const terminals: Terminal[] = [];
  const fits = { count: 0 };
  class FitAddon {
    fit(): void {
      fits.count += 1;
    }
  }
  return { Terminal, FitAddon, terminals, fits };
});
vi.mock('@xterm/xterm', () => ({ Terminal: h.Terminal }));
vi.mock('@xterm/addon-fit', () => ({ FitAddon: h.FitAddon }));
vi.mock('../../terminal/terminal-themes', () => ({ terminalTheme: () => ({ background: '#101010' }), terminalContrast: () => 1 }));
vi.mock('../../terminal/terminal-zoom', () => ({ terminalFontSize: () => 12 }));

let observed: (() => void)[] = [];

beforeEach(() => {
  h.terminals.length = 0;
  h.fits.count = 0;
  observed = [];
  vi.stubGlobal(
    'ResizeObserver',
    class {
      readonly #changed: () => void;
      constructor(changed: () => void) {
        this.#changed = changed;
      }
      observe(): void {
        observed.push(this.#changed);
      }
      disconnect(): void {
        observed = observed.filter((one) => one !== this.#changed);
      }
    },
  );
});

afterEach(async () => {
  window.dispatchEvent(new Event('pagehide'));
  await settle();
  vi.unstubAllGlobals();
  removeQueueApi();
});

const terminal = () => {
  const last = h.terminals.at(-1);
  if (!last) throw new Error('no terminal');
  return last;
};
const resize = (): void => {
  act(() => {
    for (const changed of observed) changed();
  });
};

async function show(over: Record<string, unknown> = {}, projectId = 'p1') {
  const installed = installQueueApi(over);
  const onClose = vi.fn();
  const view = render(<Dashboard projectId={projectId} onClose={onClose} />);
  await settle();
  return { ...installed, view, onClose };
}

describe('the live dashboard', () => {
  test('runs in a terminal in its slot, carries both ways, and ends when the tab goes', async () => {
    const { api, fire, view, listening } = await show();
    expect(api.openMergeQueueDashboard).toHaveBeenCalledWith('p1', { cols: 90, rows: 30 });
    expect(view.container.querySelector('.mq-terminal-slot > .mq-terminal')).toBe(terminal().opened);
    fire('data', 'd1', 'Queue');
    fire('data', 'other', 'not ours');
    expect(terminal().written).toEqual(['Queue']);
    terminal().data('q');
    terminal().resized({ cols: 100, rows: 40 });
    expect(api.sendMergeQueueDashboardInput).toHaveBeenCalledWith('d1', 'q');
    expect(api.resizeMergeQueueDashboard).toHaveBeenCalledWith('d1', { cols: 100, rows: 40 });
    resize();
    expect(h.fits.count).toBe(2);
    view.unmount();
    await settle();
    expect(api.closeMergeQueueDashboard).toHaveBeenCalledWith('d1');
    expect(terminal().disposed).toBe(true);
    expect([listening('data'), listening('exit')]).toEqual([0, 0]);
  });

  test('a redraw of the page keeps the same terminal and program', async () => {
    const { api, view, onClose } = await show();
    view.unmount();
    render(<Dashboard projectId="p1" onClose={onClose} />);
    await settle();
    expect(h.terminals).toHaveLength(1);
    expect(api.openMergeQueueDashboard).toHaveBeenCalledTimes(1);
    expect(api.closeMergeQueueDashboard).not.toHaveBeenCalled();
  });

  test('a body that left the page closes it', async () => {
    const { view, onClose } = await show();
    view.container.remove();
    resize();
    expect(onClose).toHaveBeenCalled();
  });

  test('when the program ends it says so, and opens again', async () => {
    const { api, fire, view } = await show();
    fire('exit', 'other');
    expect(screen.queryByRole('status')).toBeNull();
    fire('exit', 'd1');
    expect(screen.getByRole('status').textContent).toContain('The dashboard closed.');
    terminal().data('x');
    terminal().resized({ cols: 1, rows: 1 });
    expect(api.sendMergeQueueDashboardInput).not.toHaveBeenCalled();
    expect(api.resizeMergeQueueDashboard).not.toHaveBeenCalled();
    // A redraw shows why still.
    view.unmount();
    render(<Dashboard projectId="p1" onClose={vi.fn()} />);
    await settle();
    expect(screen.getByRole('status').textContent).toContain('The dashboard closed.');
    fireEvent.click(screen.getByRole('button', { name: 'Open again' }));
    await settle();
    expect(h.terminals).toHaveLength(2);
    expect(api.openMergeQueueDashboard).toHaveBeenCalledTimes(2);
    expect(screen.queryByRole('status')).toBeNull();
  });

  test.each([
    ['an answer', vi.fn().mockResolvedValue({ error: 'not installed' })],
    ['a failed call', vi.fn().mockRejectedValue(new Error('not installed'))],
  ])('a program that does not start says why, from %s', async (_what, openMergeQueueDashboard) => {
    await show({ openMergeQueueDashboard });
    expect(screen.getByRole('status').textContent).toContain('not installed');
  });

  test('one that starts after the tab is gone is closed at once', async () => {
    const answer = vi.fn<(value: unknown) => void>();
    const { api, view } = await show({
      openMergeQueueDashboard: vi.fn(
        () =>
          new Promise((resolve) => {
            answer.mockImplementation(resolve);
          }),
      ),
    });
    view.unmount();
    await settle();
    resize();
    answer({ id: 'late' });
    await settle();
    expect(api.closeMergeQueueDashboard).toHaveBeenCalledWith('late');
  });

  test('the button closes it, and a window that goes ends it', async () => {
    const { api, onClose } = await show();
    fireEvent.click(screen.getByRole('button', { name: 'Close the dashboard' }));
    expect(onClose).toHaveBeenCalled();
    window.dispatchEvent(new Event('pagehide'));
    expect(api.closeMergeQueueDashboard).toHaveBeenCalledWith('d1');
  });

  test('Shift+Tab is left to the page, so that the keyboard can leave the terminal', async () => {
    installQueueApi();
    render(<Dashboard projectId="p1" onClose={() => undefined} />);
    await settle();
    expect(terminal().keys({ key: 'Tab', shiftKey: true })).toBe(false);
    expect(terminal().keys({ key: 'Tab', shiftKey: false })).toBe(true);
  });
});
