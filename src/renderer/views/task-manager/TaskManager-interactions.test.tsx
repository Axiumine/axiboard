// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Task Manager's cards: the memory ring and the disk ring with their legends, the pointer and the keys on them, and the measure line.
import { act, fireEvent, render } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { api, diskUsage, GB, hostOf, MB, resetTaskManagerPage, sessionOwner, taskOwner, usage, usageWithout, viewerElements } from './controller.scenarios';
import type { ProcessUsage } from './types';

vi.mock('./legacy', async () => (await import('./controller.scenarios')).legacyModule);
vi.mock('../../ui/overlay-target', async () => (await import('./controller.scenarios')).overlayModule);

import { TaskManagerController } from './controller';
import { TaskManagerBody } from './TaskManager';

const NOW = Date.UTC(2026, 0, 1, 12, 0, 0);

const folder = (path: string, extra = {}) => ({ path, name: path.split('/').pop() ?? path, bytes: GB, isRoot: false, inside: null, alsoIn: [], ...extra });
const project = (id: string, bytes: number, folders = [folder(`/work/${id}`, { isRoot: true })]) => ({ id, name: id, status: null, bytes, ringBytes: bytes, folders });
const measured = (projects: ReturnType<typeof project>[], extra = {}) => ({ ok: true, measuring: false, measuredAt: NOW - 5 * 60000, totalBytes: 10 * GB, projects, ...extra });

beforeEach(() => {
  resetTaskManagerPage();
  vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'] });
  vi.setSystemTime(NOW);
  Element.prototype.scrollIntoView = vi.fn();
});

afterEach(() => {
  vi.useRealTimers();
});

async function drawn(data: ProcessUsage, disk: unknown = null) {
  const controller = new TaskManagerController(hostOf({}, true), { ...viewerElements(), viewer: null });
  api.getProcessUsage.mockResolvedValue(data);
  diskUsage.mockResolvedValue(disk);
  await act(async () => { await controller.refresh(); });
  const view = render(<TaskManagerBody controller={controller} />);
  return { controller, ...view };
}

const q = (container: HTMLElement, selector: string) => container.querySelector<HTMLElement>(selector);
const all = (container: HTMLElement, selector: string) => [...container.querySelectorAll<HTMLElement>(selector)];
const owners = () => [sessionOwner('a', { found: true, rssBytes: GB }), taskOwner('/work/a', 'build', { found: true, rssBytes: 500 * MB })];

describe('the memory card', () => {
  test('what is in use on the computer is shown beside the app\'s own, with the free memory in the hint', async () => {
    const { container } = await drawn(usage(owners()));
    expect(q(container, '.pm-card-label')?.textContent).toBe('Memory');
    expect(q(container, '.pm-v-ours')?.textContent).toBe('1.68 GB');
    expect(q(container, '.pm-v-used')?.textContent).toBe('/ 8.00 GB');
    expect(q(container, '.pm-card-key')?.textContent).toBe('Axiboard and its sessions / in use / installed');
    expect(q(container, '.pm-ring-big')?.textContent).toBe('50%');
    expect(q(container, '.pm-ring-small')?.textContent).toBe('in use');
    expect(q(container, '.pm-ring')?.getAttribute('aria-label')).toContain('is in use on this computer');
    expect(q(container, '.pm-card-mem .pm-card-hint')?.textContent).toBe('app 200 MB · 1 session, 1 task 1.49 GB · 3 processes · 8.00 GB free');
  });

  test('without the memory in use the card shows the app\'s own share', async () => {
    const { container } = await drawn(usageWithout(['usedMemBytes'], [sessionOwner('a', { found: true })]));
    expect(q(container, '.pm-v-used')).toBeNull();
    expect(q(container, '.pm-card-key')?.textContent).toBe('Axiboard and its sessions / installed');
    expect(q(container, '.pm-ring-small')?.textContent).toBe('Axiboard');
    expect(q(container, '.pm-ring')?.getAttribute('aria-label')).toMatch(/^Axiboard and its sessions use .* installed$/);
    expect(q(container, '.pm-card-mem .pm-card-hint')?.textContent).not.toContain('free');
  });

  test('two sessions and one process are said in the plural and the singular', async () => {
    const { container } = await drawn(usage([sessionOwner('a', { processCount: 1 }), sessionOwner('b', { processCount: 0 })], { app: { rssBytes: 1 } }));
    expect(q(container, '.pm-card-mem .pm-card-hint')?.textContent).toContain('2 sessions');
    expect(q(container, '.pm-card-mem .pm-card-hint')?.textContent).toContain('1 process');
    const one = await drawn(usage([sessionOwner('a', { processCount: 1 })], { app: { rssBytes: 1 } }));
    expect(q(one.container, '.pm-card-mem .pm-card-hint')?.textContent).toContain('1 session ');
  });

  test('an empty total of memory has no percentage', async () => {
    const { container } = await drawn(usageWithout(['usedMemBytes'], [], { totalMemBytes: 0 }));
    expect(q(container, '.pm-ring-big')?.textContent).toBe('—');
  });
});

describe('the rings and their legends', () => {
  test('a legend row with an owner shows it in the list, and a click on its slice does too', async () => {
    const { container } = await drawn(usage(owners()));
    const row = q(container, '.pm-legend-row[data-owner="session:a"]') as HTMLElement;
    expect(row.title).toBe('Show it in the list');
    expect(row.className).toContain('pm-legend-owner');
    fireEvent.click(row);
    expect(Element.prototype.scrollIntoView).toHaveBeenCalledOnce();
    const target = q(container, '.pm-owner[data-key="session:a"]') as HTMLElement;
    expect(target.classList.contains('pm-flash')).toBe(true);
    act(() => { vi.advanceTimersByTime(1600); });
    expect(target.classList.contains('pm-flash')).toBe(false);
    fireEvent.click(q(container, 'path[data-owner="task:/work/a|build"]') as HTMLElement);
    expect(Element.prototype.scrollIntoView).toHaveBeenCalledTimes(2);
  });

  test('a slice whose row is not in the list shows nothing', async () => {
    const { container } = await drawn(usage(owners()));
    const row = q(container, '.pm-legend-row[data-owner="session:a"]') as HTMLElement;
    row.dataset.owner = 'session:gone';
    fireEvent.click(row);
    expect(Element.prototype.scrollIntoView).not.toHaveBeenCalled();
    fireEvent.keyDown(row, { key: 'Enter' });
    expect(Element.prototype.scrollIntoView).not.toHaveBeenCalled();
  });

  test('Enter and Space on a legend row show the owner, other keys do not', async () => {
    const { container } = await drawn(usage(owners()));
    const row = q(container, '.pm-legend-row[data-owner="session:a"]') as HTMLElement;
    fireEvent.keyDown(row, { key: 'a' });
    expect(Element.prototype.scrollIntoView).not.toHaveBeenCalled();
    fireEvent.keyDown(row, { key: 'Enter' });
    fireEvent.keyDown(row, { key: ' ' });
    expect(Element.prototype.scrollIntoView).toHaveBeenCalledTimes(2);
    fireEvent.keyDown(q(container, '.pm-footnote') as HTMLElement, { key: 'Enter' });
    expect(Element.prototype.scrollIntoView).toHaveBeenCalledTimes(2);
  });

  test('pointing at a slice or a row lights it and dims the others, and shows it in the middle', async () => {
    const { container, controller } = await drawn(usage(owners()));
    const slice = q(container, 'path[data-slice="mem:session:a"]') as HTMLElement;
    fireEvent.mouseOver(slice);
    expect(controller.getSnapshot().activeSlice).toBe('mem:session:a');
    expect(q(container, 'path[data-slice="mem:session:a"]')?.getAttribute('class')).toBe('pm-slice is-active');
    expect(q(container, 'path[data-slice="mem:app"]')?.getAttribute('class')).toBe('pm-slice is-dim');
    expect(q(container, '.pm-ring-big')?.textContent).toBe('1.00 GB');
    expect(q(container, '.pm-ring-small')?.textContent).toMatch(/ · 6\.3%$/);
    expect(q(container, '.pm-legend-row[data-slice="mem:session:a"]')?.className).toContain('is-active');
    fireEvent.mouseOut(slice, { relatedTarget: q(container, '.pm-legend-row[data-slice="mem:app"]') });
    expect(controller.getSnapshot().activeSlice).toBe('mem:app');
    fireEvent.mouseOut(q(container, '.pm-legend-row[data-slice="mem:app"]') as HTMLElement, { relatedTarget: document.body });
    expect(controller.getSnapshot().activeSlice).toBeNull();
    fireEvent.mouseOut(q(container, '.pm-footnote') as HTMLElement);
    fireEvent.mouseOver(q(container, '.pm-footnote') as HTMLElement);
    expect(controller.getSnapshot().activeSlice).toBeNull();
  });

  test('the focus does the same, and a blur that stays on a slice keeps it', async () => {
    const { container, controller } = await drawn(usage(owners()));
    const first = q(container, '.pm-legend-row[data-slice="mem:session:a"]') as HTMLElement;
    const second = q(container, '.pm-legend-row[data-slice="mem:app"]') as HTMLElement;
    fireEvent.focus(first);
    expect(controller.getSnapshot().activeSlice).toBe('mem:session:a');
    fireEvent.blur(first, { relatedTarget: second });
    expect(controller.getSnapshot().activeSlice).toBe('mem:session:a');
    fireEvent.blur(first, { relatedTarget: null });
    expect(controller.getSnapshot().activeSlice).toBeNull();
    fireEvent.focus(q(container, '.pm-footnote') as HTMLElement);
    fireEvent.blur(q(container, '.pm-footnote') as HTMLElement);
    expect(controller.getSnapshot().activeSlice).toBeNull();
  });

  test('a ring of another kind than the one lit is not marked', async () => {
    const { container, controller } = await drawn(usage(owners()));
    act(() => { controller.pointAt('disk:used'); });
    expect(q(container, 'path[data-slice="mem:app"]')?.getAttribute('class')).toBe('pm-slice');
    expect(q(container, '.pm-ring-big')?.textContent).toBe('50%');
  });
});

describe('the disk card', () => {
  test('the first disk with its ring, how full it is and any other disk as a bar', async () => {
    const disks = [
      { name: 'Root', mount: '/', totalBytes: 500e9, freeBytes: 200e9, primary: true },
      { name: 'Backup', mount: '/mnt/backup', totalBytes: 1e12, freeBytes: 100e9 },
    ];
    const { container } = await drawn(usage(owners(), { disks }));
    expect(q(container, '.pm-card-disks .pm-card-label')?.textContent).toBe('Disk · 2 disks');
    expect(q(container, '.pm-card-disks .pm-card-hint')?.textContent).toContain('on Root');
    expect(q(container, '.pm-disk')?.title).toBe('/mnt/backup');
    expect(q(container, '.pm-disk-name')?.textContent).toBe('Backup');
    expect(q(container, '.pm-disk-free')?.textContent).toContain('free of');
    expect(q(container, '.pm-meter span')?.className).toBe('pm-level-mid');
    expect(q(container, '.pm-low')).toBeNull();
  });

  test('a disk that is nearly full, or low on space, says so', async () => {
    const full = await drawn(usage([], { disks: [{ name: 'Root', mount: '/', totalBytes: 100e9, freeBytes: 2e9 }] }));
    expect(q(full.container, '.pm-low-high')?.textContent).toBe('Almost full');
    full.unmount();
    const low = await drawn(usage([], { disks: [{ name: 'Root', mount: '/', totalBytes: 100e9, freeBytes: 12e9 }] }));
    expect(q(low.container, '.pm-low')?.textContent).toBe('Low on space');
    expect(q(low.container, '.pm-low-high')).toBeNull();
  });

  test('a computer with no disk, or a disk of no size, has no disk card or no percentage', async () => {
    const none = await drawn(usage([], { disks: [] }));
    expect(q(none.container, '.pm-card-disks')).toBeNull();
    none.unmount();
    const empty = await drawn(usage([], { disks: [{ name: 'Root', mount: '/', totalBytes: 0, freeBytes: 0 }] }));
    expect(q(empty.container, '.pm-card-disks .pm-ring-big')?.textContent).toBe('—');
    empty.unmount();
    const gone = await drawn(usage([], { disks: [{ name: 'Root', mount: '/', totalBytes: undefined as unknown as number, freeBytes: undefined as unknown as number }] }));
    expect(q(gone.container, '.pm-card-disks')).not.toBeNull();
  });

  test('the sizes follow the system: 1000 to the kilobyte on a Mac', async () => {
    const mac = await drawn(usage([], { platform: 'darwin', disks: [{ name: 'Mac', mount: '/', totalBytes: 500e9, freeBytes: 100e9 }] }));
    expect(q(mac.container, '.pm-card-disks .pm-card-value')?.textContent).toContain('400 GB');
  });
});

describe('the measure line and the folders of the disk legend', () => {
  const projects = [project('demo', 3 * GB, [folder('/work/demo', { isRoot: true, bytes: 2 * GB }), folder('/work/libs', { alsoIn: ['blog'] })]), project('blog', GB)];

  test('says the projects are measured, and how long ago', async () => {
    for (const [ago, text] of [[10 * 1000, 'just now'], [5 * 60000, '5 min ago'], [3 * 3600000, '3 h ago']] as const) {
      const { container, unmount } = await drawn(usage([]), measured(projects, { measuredAt: NOW - ago }));
      expect(q(container, '.pm-card-disks .pm-card-hint + .pm-card-hint')?.textContent).toBe(`Projects measured ${text} · Measure again`);
      unmount();
    }
  });

  test('says it is measuring, the first time and again', async () => {
    const first = await drawn(usage([]), { ok: true, measuring: true });
    expect(q(first.container, '.pm-card-disks .pm-card-hint + .pm-card-hint')?.textContent).toBe('Measuring the projects (their folder and attached folders)…');
    first.unmount();
    const again = await drawn(usage([]), measured(projects, { measuring: true }));
    expect(q(again.container, '.pm-card-disks .pm-card-hint + .pm-card-hint')?.textContent).toBe('Measuring the projects again…');
    again.unmount();
    const unknown = await drawn(usage([]), measured(projects, { measuredAt: 0 }));
    expect(q(unknown.container, '.pm-card-disks .pm-card-hint + .pm-card-hint')?.textContent).toBe('');
  });

  test('"Measure again" measures the disks again', async () => {
    const { container } = await drawn(usage([]), measured(projects));
    await act(async () => { fireEvent.click(q(container, '[data-disk-action="measure"]') as HTMLElement); await vi.advanceTimersByTimeAsync(0); });
    expect(diskUsage).toHaveBeenLastCalledWith(true);
  });

  test('a project\'s legend row opens to its folders, and a click or a key on it again closes them', async () => {
    const { container, controller } = await drawn(usage([]), measured(projects));
    const row = q(container, '.pm-legend-row[data-expand="disk:project:demo"]') as HTMLElement;
    expect(row.getAttribute('aria-expanded')).toBe('false');
    fireEvent.click(row);
    expect(controller.getSnapshot().openLegend.has('disk:project:demo')).toBe(true);
    expect(all(container, '.pm-legend-row').length).toBeGreaterThan(3);
    fireEvent.keyDown(q(container, '.pm-legend-row[data-expand="disk:project:demo"]') as HTMLElement, { key: 'Enter' });
    expect(controller.getSnapshot().openLegend.has('disk:project:demo')).toBe(false);
    fireEvent.keyDown(q(container, '.pm-legend-row[data-expand="disk:project:demo"]') as HTMLElement, { key: ' ' });
    expect(controller.getSnapshot().openLegend.has('disk:project:demo')).toBe(true);
  });

  test('a legend row that is not an expander is left alone by the keys', async () => {
    const { container, controller } = await drawn(usage([]), measured(projects));
    fireEvent.keyDown(q(container, '.pm-legend-row[data-slice="disk:free"]') as HTMLElement, { key: 'Enter' });
    expect(controller.getSnapshot().openLegend.size).toBe(0);
  });

  test('a project that is shared in part is tagged, and the others behind "N other projects" are listed', async () => {
    const many = ['a', 'b', 'c', 'd', 'e', 'f', 'g'].map((id, i) => project(id, (10 - i) * GB / 4));
    many[0] = { ...project('a', 4 * GB), ringBytes: 2 * GB };
    const { container } = await drawn(usage([]), measured(many, { totalBytes: 30 * GB }));
    expect(all(container, '.pm-legend-tag').map(el => el.textContent)).toEqual(['shared']);
    fireEvent.click(q(container, '.pm-legend-row[data-expand="disk:other-projects"]') as HTMLElement);
    expect(container.textContent).toContain('f');
  });

  test('"Other files" opens the disk and reads its mount point', async () => {
    const { container } = await drawn(usage([]), measured(projects));
    await act(async () => { fireEvent.click(q(container, '.pm-legend-row[data-expand="disk:other-files"]') as HTMLElement); await vi.advanceTimersByTimeAsync(0); });
    expect(api.getDiskFolderChildren).toHaveBeenCalledWith('/', false, 10);
  });
});
