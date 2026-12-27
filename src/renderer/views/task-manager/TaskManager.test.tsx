// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Task Manager's body: the cards, one row per session or task, and what a click, a key or the pointer does on them.
import { act, fireEvent, render } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { api, at, GB, hostOf, MB, page, proc, resetTaskManagerPage, sessionOwner, taskOwner, usage, viewerElements } from './controller.scenarios';
import type { Owner, ProcessUsage } from './types';

vi.mock('./legacy', async () => (await import('./controller.scenarios')).legacyModule);
vi.mock('../../ui/overlay-target', async () => (await import('./controller.scenarios')).overlayModule);

import { TaskManagerController } from './controller';
import { TaskManagerBody } from './TaskManager';
import { must } from '../../../../testing/must';

const NOW = Date.UTC(2026, 0, 1, 12, 0, 0);

beforeEach(() => {
  resetTaskManagerPage();
  vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'] });
  vi.setSystemTime(NOW);
  Element.prototype.scrollIntoView = vi.fn();
});

afterEach(() => {
  vi.useRealTimers();
});

/** A body drawn from the measurement the page would give. */
async function drawn(data: ProcessUsage | null, options: { error?: Error; sessions?: Record<string, { name?: string }> } = {}) {
  const host = hostOf(options.sessions ?? {}, true);
  const controller = new TaskManagerController(host, { ...viewerElements(), viewer: null });
  if (options.error) api.getProcessUsage.mockRejectedValue(options.error);
  else if (data) api.getProcessUsage.mockResolvedValue(data);
  await act(async () => {
    await controller.refresh();
  });
  const view = render(<TaskManagerBody controller={controller} />);
  return { controller, host, ...view };
}

const q = (container: HTMLElement, selector: string) => container.querySelector<HTMLElement>(selector);
const all = (container: HTMLElement, selector: string) => [...container.querySelectorAll<HTMLElement>(selector)];

describe('before and without a measurement', () => {
  test('nothing is drawn before the first render', () => {
    const controller = new TaskManagerController(hostOf({}, true), viewerElements());
    const { container } = render(<TaskManagerBody controller={controller} />);
    expect(container.innerHTML).toBe('');
  });

  test('"Measuring…" until the first answer, and an error says why when there is no answer at all', () => {
    const controller = new TaskManagerController(hostOf({}, true), viewerElements());
    const { container } = render(<TaskManagerBody controller={controller} />);
    act(() => {
      controller.render();
    });
    expect(q(container, '.pm-empty')?.textContent).toBe('Measuring…');
  });

  test('a refresh that failed with nothing measured shows the error', async () => {
    const controller = new TaskManagerController(hostOf({}, true), { ...viewerElements(), viewer: null });
    api.getProcessUsage.mockRejectedValue(new Error('no answer'));
    const { container } = render(<TaskManagerBody controller={controller} />);
    await act(async () => {
      await controller.refresh();
    });
    expect(controller.getSnapshot().data).toBeNull();
    act(() => {
      controller.render();
    });
    expect(q(container, '.pm-empty')?.textContent).toBe('Could not read the process list: no answer');
  });
});

describe('the list', () => {
  test('one row for each owner with its badges, its sub line, its RAM bar and its buttons', async () => {
    const owners: Owner[] = [
      sessionOwner('a', { runtime: 'codex', projectPath: '/work/demo', pid: 4242, found: true, busy: true, rssBytes: 3 * GB, cpu: 55, startedAt: NOW - 90 * 60000, processCount: 3 }),
      sessionOwner('b', { type: 'terminal', found: true, rssBytes: 1.5 * GB, cpu: 4.26, startedAt: NOW - 30 * 1000 }),
      sessionOwner('c', { runtime: 'aider', found: false, rssBytes: 200 * MB, cpu: null, startedAt: NOW - 3 * 86400000, stopRequested: true }),
      taskOwner('/work/demo', 'build', { found: true, rssBytes: 0, cpu: 0, startedAt: NOW - 20 * 60000 }),
    ];
    const { container } = await drawn(usage(owners), { sessions: { a: { name: 'Fix it' } } });
    const rows = all(container, '.pm-owner');
    expect(rows.map((row) => row.dataset.key)).toEqual(['session:a', 'session:b', 'session:c', 'task:/work/demo|build']);
    const row = (i: number) => at(rows, i);
    expect(q(row(0), '.pm-title-text')?.textContent).toBe('Fix it');
    expect(q(row(0), '.pm-badge-busy')?.textContent).toBe('working');
    expect(q(row(0), '.pm-sub')?.textContent).toBe('Codex · /work/demo · PID 4242');
    expect(q(row(0), '.pm-ram-value')?.textContent).toBe('3.00 GB');
    expect(q(row(0), '.pm-bar span')?.className).toBe('pm-level-high');
    expect(q(row(0), '.pm-uptime')?.textContent).toBe('1h 30m');
    expect(all(row(0), '.pm-num').map((el) => el.textContent)).toEqual(['3', '55%']);
    expect(q(row(1), '.pm-bar span')?.className).toBe('pm-level-mid');
    expect(q(row(1), '.pm-uptime')?.textContent).toBe('<1m');
    expect(all(row(1), '.pm-num')[1]?.textContent).toBe('4.3%');
    expect(q(row(1), '.pm-title-text')?.textContent).toBe('Terminal');
    expect(q(row(2), '.pm-badge-stop')?.textContent).toBe('stopping…');
    expect(all(row(2), '.pm-badge').map((el) => el.textContent)).toEqual(['stopping…', 'not measured']);
    expect(all(row(2), '.pm-num')[1]?.textContent).toBe('—');
    expect(q(row(2), '.pm-uptime')?.textContent).toBe('3d 0h');
    expect(q(row(2), '.pm-actions .pm-btn-danger')?.textContent).toBe('Force kill');
    expect(q(row(3), '.pm-title-text')?.textContent).toBe('build');
    expect(q(row(3), '.pm-uptime')?.textContent).toBe('20m');
    expect(q(row(3), '.pm-bar span')?.style.width).toBe('1.5%');
    expect(q(row(3), '.pm-btn-ghost')?.title).toBe("Show this task's output");
    expect(q(row(3), '.pm-btn-stop')?.title).toBe('Stop this task');
    expect(q(row(0), '.pm-btn-stop')?.title).toBe('Stop this session');
    expect(q(row(0), '.pm-btn-ghost')?.title).toBe('Show this session');
  });

  test('a session without a start time and without a total of RAM has no uptime and no share', async () => {
    const { container } = await drawn(usage([sessionOwner('a', { found: true })], { totalMemBytes: 0 }));
    expect(q(container, '.pm-uptime')?.textContent).toBe('—');
    expect(q(container, '.pm-ram-share')?.textContent).toBe('');
  });

  test('a share of RAM is rounded from 10 %, and has a decimal under it', async () => {
    const owners = [sessionOwner('a', { found: true, rssBytes: 4 * GB }), sessionOwner('b', { found: true, rssBytes: GB / 2 })];
    const { container } = await drawn(usage(owners));
    expect(all(container, '.pm-ram-share').map((el) => el.textContent)).toEqual(['25% of RAM', '3.1% of RAM']);
  });

  test('no owner, no row', async () => {
    const { container } = await drawn(usage([]));
    expect(container.textContent).toContain('No session or task is running.');
    expect(container.querySelector('.pm-owner')).toBeNull();
  });

  test('an owner whose bar has no maximum has a bar of no width', async () => {
    const { container } = await drawn(usage([sessionOwner('a', { found: true, rssBytes: 0 })]));
    expect(q(container, '.pm-bar span')?.getAttribute('style')).toBe('width: 0%;');
  });

  test('a Claude session of a runtime the list does not know has the terminal icon', async () => {
    const { container } = await drawn(usage([sessionOwner('a', { runtime: 'aider', found: true })]));
    expect(q(container, '.pm-icon svg')).not.toBeNull();
  });

  test('the footnote says how the memory is measured, and what is not measured on Windows', async () => {
    const note = async (extra: Partial<ProcessUsage>) => {
      const { container, unmount } = await drawn(usage([], extra));
      const text = q(container, '.pm-footnote')?.innerHTML ?? '';
      unmount();
      return text;
    };
    expect(await note({ memoryMeasure: 'footprint' })).toContain('Activity Monitor');
    expect(await note({ memoryMeasure: 'working-set' })).toContain('working set');
    expect(await note({ memoryMeasure: 'rss' })).toContain('resident memory');
    const windows = await note({ platform: 'win32', memoryMeasure: 'working-set' });
    expect(windows).toContain('<br>CPU is not measured on Windows');
  });
});

describe('the processes of a row', () => {
  const owner = sessionOwner('a', {
    found: true,
    processes: [proc(10, { depth: 0, label: 'claude', command: 'claude --resume' }), proc(11, { depth: 1, name: 'node', cpu: 12.4, rssBytes: 40 * MB }), proc(12, { depth: 12, name: '', label: '', cpu: 0 })],
  });

  test('a row opens to its tree, with a Kill button for each process but the first', async () => {
    const { container, controller } = await drawn(usage([owner]));
    expect(container.querySelector('.pm-procs')).toBeNull();
    fireEvent.click(must(q(container, '.pm-expand')));
    expect(controller.getSnapshot().expanded.has('session:a')).toBe(true);
    const procs = all(container, '.pm-proc:not(.pm-proc-head)');
    expect(procs).toHaveLength(3);
    expect(q(at(procs, 0), '.pm-proc-root')?.textContent).toBe('root');
    expect(q(at(procs, 0), '.pm-proc-cmd')?.title).toBe('claude --resume');
    expect(q(at(procs, 1), '.pm-btn')?.textContent).toBe('Kill');
    expect(q(at(procs, 1), '.pm-proc-branch')?.textContent).toBe('└');
    expect(q(at(procs, 1), '.pm-proc-name')?.style.paddingLeft).toBe('14px');
    expect(all(at(procs, 1), '.pm-num').map((el) => el.textContent)).toEqual(['12%', '40 MB']);
    expect(q(at(procs, 2), '.pm-proc-name')?.textContent).toBe('└?');
    expect(q(at(procs, 2), '.pm-proc-name')?.style.paddingLeft).toBe('112px');
    expect(q(at(procs, 2), '.pm-proc-cmd')?.textContent).toBe('');
    expect(all(at(procs, 2), '.pm-num')[0]?.textContent).toBe('0.0%');
  });

  test('a tree with no process says so, and a long one is cut at 60 rows', async () => {
    const empty = await drawn(usage([sessionOwner('a', { found: true, processes: [] })]));
    fireEvent.click(must(q(empty.container, '.pm-expand')));
    expect(q(empty.container, '.pm-proc-empty')?.textContent).toBe('No process found for this PID.');
    empty.unmount();
    for (const [count, expected] of [
      [61, '…and 1 more process, 10 MB in all.'],
      [63, '…and 3 more processes, 30 MB in all.'],
    ] as const) {
      const many = Array.from({ length: count }, (_, i) => proc(1000 + i, { depth: i ? 1 : 0 }));
      const { container, unmount } = await drawn(usage([sessionOwner('a', { found: true, processes: many })]));
      fireEvent.click(must(q(container, '.pm-expand')));
      expect(all(container, '.pm-proc:not(.pm-proc-head)')).toHaveLength(60);
      expect(q(container, '.pm-proc-empty')?.textContent).toBe(expected);
      unmount();
    }
  });

  test('a process already asked to end offers SIGKILL', async () => {
    const { container, controller } = await drawn(usage([owner]));
    fireEvent.click(must(q(container, '.pm-expand')));
    await act(async () => {
      fireEvent.click(at(all(container, '.pm-proc [data-action="kill"]'), 0));
      await Promise.resolve();
    });
    expect(api.killOwnedProcess).toHaveBeenCalledWith({ kind: 'session', id: 'a' }, 11, false);
    act(() => {
      controller.render();
    });
    const button = q(container, '.pm-proc [data-action="kill"]');
    expect(button?.textContent).toBe('Force kill');
    expect(button?.className).toContain('pm-btn-danger');
    expect(button?.title).toBe('Still running: send SIGKILL');
  });
});

describe('the buttons of a row', () => {
  test('Open shows the session, Stop asks to stop it, and then Force kill takes its place', async () => {
    const { container, host } = await drawn(usage([sessionOwner('a', { found: true })]));
    fireEvent.click(must(q(container, '[data-action="open"]')));
    expect(host.calls.openOwner).toHaveBeenCalledWith({ kind: 'session', id: 'a' });
    let finish: (value: { ok: boolean }) => void = () => {};
    api.stopOwner.mockReturnValueOnce(
      new Promise((done) => {
        finish = done;
      }),
    );
    fireEvent.click(must(q(container, '[data-action="stop"]')));
    expect(q(container, '.pm-btn-stop')?.textContent).toBe('Stopping…');
    expect(q(container, '.pm-btn-stop')?.hasAttribute('disabled')).toBe(true);
    expect(q(container, '.pm-badge-stop')?.textContent).toBe('stopping…');
    await act(async () => {
      finish({ ok: true });
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(q(container, '[data-action="force"]')?.textContent).toBe('Force kill');
    await act(async () => {
      fireEvent.click(must(q(container, '[data-action="force"]')));
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(api.forceStopOwner).toHaveBeenCalledWith({ kind: 'session', id: 'a' });
  });

  test('a click on an action of an owner that is gone does nothing', async () => {
    const { container, controller } = await drawn(usage([sessionOwner('a', { found: true })]));
    const button = must(q(container, '[data-action="stop"]'));
    button.dataset.key = 'session:gone';
    fireEvent.click(button);
    expect(page.confirmOnTarget).not.toHaveBeenCalled();
    expect(controller.getSnapshot().stopAsked.size).toBe(0);
  });

  test('a button with an action that is not known does nothing', async () => {
    const { container } = await drawn(usage([sessionOwner('a', { found: true })]));
    const button = must(q(container, '[data-action="stop"]'));
    button.dataset.action = 'unknown';
    fireEvent.click(button);
    expect(page.confirmOnTarget).not.toHaveBeenCalled();
  });

  test('clicking the name toggles the row, a click on nothing in particular does not', async () => {
    const { container, controller } = await drawn(usage([sessionOwner('a', { found: true })]));
    fireEvent.click(must(q(container, '.pm-name')));
    expect(controller.getSnapshot().expanded.has('session:a')).toBe(true);
    fireEvent.click(must(q(container, '.pm-footnote')));
    expect(controller.getSnapshot().expanded.size).toBe(1);
  });
});
