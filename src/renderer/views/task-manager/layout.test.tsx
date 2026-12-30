// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// How the Task Manager is laid out (the cards, the table under them, the two
// tables side by side, a card that fills the page), the folders of the disk's
// card, and the code graphs: how much each project's take, the ones to review,
// the deletes and the re-indexes.
// Run: npx vitest run src/renderer/views/task-manager/layout.test.tsx
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { TaskManagerController } from './controller';
import { TaskManagerBody } from './TaskManager';
import { deleteQuestion, graphTitle, groupGraphs, indexedTwice, notDeleted, withGraphs } from '../../../../shared/src/graph-groups';
import type { Graph, GraphUsage } from '../../../../shared/src/graph-groups';
import type { TaskManagerHost } from './types';
import { callsOf, must } from '../../../../testing/must';
import { wireProjectPage } from '../../app/wire/project-page';
import { wireSessions } from '../../app/wire/sessions';
import { wireShell } from '../../app/wire/shell';

wireProjectPage();
wireSessions();
wireShell();

const GB = 1e9;
const graph = (name: string, path: string, bytes: number, extra: Partial<Graph> = {}): Graph => ({
  name,
  path,
  bytes,
  state: 'project',
  projectId: null,
  projectName: null,
  folder: null,
  ...extra,
});
const ofProject = (name: string, path: string, bytes: number, project: string): Graph => graph(name, path, bytes, { projectId: project.toLowerCase(), projectName: project, folder: path });

const GRAPHS: Graph[] = [
  graph('old-1', '/home/demo/shop.worktrees/old-1', 6 * GB, { state: 'gone' }),
  graph('old-2', '/home/demo/shop.worktrees/old-2', 3 * GB, { state: 'gone' }),
  ofProject('shop', '/home/demo/shop', 2 * GB, 'Shop'),
  graph('notes', '/home/demo/notes', GB, { state: 'loose' }),
  ofProject('api', '/home/demo/api', 0.5 * GB, 'Api'),
  graph('shop-docs', '/home/demo/shop/docs', 0.25 * GB, { projectId: 'shop', projectName: 'Shop' }),
];
const usageOf = (graphs: Graph[] | null, extra: Partial<GraphUsage> = {}): GraphUsage => ({
  ok: true,
  measuring: false,
  measuredAt: 1,
  graphs,
  totalBytes: graphs ? graphs.reduce((sum, g) => sum + g.bytes, 0) : null,
  error: null,
  ...extra,
});

const host: TaskManagerHost = {
  standalone: true,
  sessionFor: () => null,
  openOwner: vi.fn(),
  stopRequested: vi.fn(),
  stopped: vi.fn(),
  forceStopped: vi.fn(),
};
const api = {
  getProcessUsage: vi.fn(),
  getProjectDiskUsage: vi.fn(),
  getGraphUsage: vi.fn(),
  deleteGraphs: vi.fn(),
  reindexGraph: vi.fn(),
  getDiskFolderChildren: vi.fn(),
};
let controller: TaskManagerController;

beforeEach(() => {
  vi.useFakeTimers();
  for (const fake of Object.values(api)) fake.mockReset();
  api.getProcessUsage.mockResolvedValue({
    platform: 'darwin',
    sampledAt: 0,
    totalMemBytes: 16 * GB,
    usedMemBytes: 8 * GB,
    app: { rssBytes: GB, processCount: 2 },
    owners: [],
    disks: [{ name: 'Disk', mount: '/', totalBytes: 100 * GB, freeBytes: 20 * GB, primary: true }],
  });
  api.getProjectDiskUsage.mockResolvedValue({ ok: true, measuring: false, measuredAt: 1, projects: [], totalBytes: 0 });
  api.getGraphUsage.mockResolvedValue(usageOf(GRAPHS));
  Object.assign(window, { api: api });
  localStorage.clear();
  vi.spyOn(window, 'confirm').mockReturnValue(true);
  vi.spyOn(window, 'alert').mockReturnValue();
});
afterEach(() => {
  controller.dispose();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

const settle = () =>
  act(async () => {
    await vi.advanceTimersByTimeAsync(0);
  });

async function open(view: 'RAM' | 'Disk' = 'Disk') {
  controller = new TaskManagerController(host, { status: null, refresh: null });
  render(<TaskManagerBody controller={controller} />);
  act(() => {
    controller.start();
  });
  await settle();
  if (view === 'Disk') await press(screen.getByRole('button', { name: 'Disk' }));
}

async function press(element: HTMLElement) {
  fireEvent.click(element);
  await settle();
}

const list = () => within(screen.getByRole('region', { name: 'Code graphs by project' }));
const summary = () => within(screen.getByRole('region', { name: 'Code graphs' }));
const confirmed = () => String(vi.mocked(window.confirm).mock.calls.at(-1)?.[0]);

const ram = () => screen.queryByText('No session or task is running.');
const graphs = () => screen.queryByRole('region', { name: 'Code graphs by project' });

test('the cards are always there, and the switch under them picks the table', async () => {
  await open('RAM');
  expect(screen.getByRole('button', { name: 'RAM' })).toHaveAttribute('aria-pressed', 'true');
  for (const shown of [true, false]) {
    expect(screen.getByText('Axiboard and its sessions / in use / installed')).toBeInTheDocument();
    expect(screen.getByText('used / size')).toBeInTheDocument();
    expect(Boolean(ram())).toBe(shown);
    expect(Boolean(graphs())).toBe(!shown);
    if (shown) await press(screen.getByRole('button', { name: 'Disk' }));
  }
  await press(screen.getByRole('button', { name: 'RAM' }));
  expect(ram()).toBeInTheDocument();
});

test('merged, each table is under its card, and the choice is remembered', async () => {
  await open('RAM');
  await press(screen.getByRole('checkbox', { name: 'Merge views' }));
  expect(ram()).toBeInTheDocument();
  expect(graphs()).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'RAM' })).toBeDisabled();
  controller.dispose();
  cleanup();
  await open('RAM');
  expect(screen.getByRole('checkbox', { name: 'Merge views' })).toBeChecked();
  await press(screen.getByRole('checkbox', { name: 'Merge views' }));
  await press(screen.getByRole('button', { name: 'Disk' }));
  controller.dispose();
  cleanup();
  await open('RAM');
  expect(graphs()).toBeInTheDocument();
  expect(ram()).toBeNull();
});

test('a saved choice that cannot be read is the first one', async () => {
  for (const saved of ['{', 'null', '{"view":"cpu","merged":"yes"}']) {
    localStorage.setItem('taskManagerLayout', saved);
    await open('RAM');
    expect(ram()).toBeInTheDocument();
    expect(graphs()).toBeNull();
    controller.dispose();
    cleanup();
  }
  await open('RAM');
});

test('a card fills the page, alone, and goes back with its button or Escape', async () => {
  await open('RAM');
  await press(screen.getByRole('button', { name: 'Fill the page: Memory' }));
  expect(screen.getByText('Axiboard and its sessions / in use / installed')).toBeInTheDocument();
  expect(screen.queryByText('used / size')).toBeNull();
  expect(ram()).toBeNull();
  const back = screen.getByRole('button', { name: 'Back to all: Memory' });
  expect(back).toHaveFocus();
  await press(back);
  expect(ram()).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Fill the page: Memory' })).toHaveFocus();

  await press(screen.getByRole('button', { name: 'Fill the page: Disk' }));
  expect(screen.queryByText('Axiboard and its sessions / in use / installed')).toBeNull();
  fireEvent.keyDown(screen.getByRole('button', { name: 'Back to all: Disk' }), { key: 'Escape' });
  await settle();
  expect(ram()).toBeInTheDocument();
  fireEvent.keyDown(screen.getByRole('button', { name: 'Fill the page: Disk' }), { key: 'Escape' });
  expect(ram()).toBeInTheDocument();

  await press(screen.getByRole('button', { name: 'Disk' }));
  await press(screen.getByRole('button', { name: 'Fill the page: Code graphs' }));
  expect(graphs()).toBeInTheDocument();
  expect(screen.queryByText('used / size')).toBeNull();
});

test('a session picked in the ring shows in the list, wherever the page was', async () => {
  const usage = (await api.getProcessUsage()) as { owners: unknown[] };
  api.getProcessUsage.mockResolvedValue({ ...usage, owners: [{ kind: 'session', id: 's1', type: 'terminal', rssBytes: GB, processCount: 1, found: true, processes: [] }] });
  const scrolled = vi.fn();
  Element.prototype.scrollIntoView = scrolled;
  const pick = () => press(screen.getByTitle('Show it in the list'));
  await open('RAM');
  await pick();
  expect(scrolled).toHaveBeenCalledTimes(1);
  await press(screen.getByRole('button', { name: 'Disk' }));
  await pick();
  expect(screen.getByRole('button', { name: 'RAM' })).toHaveAttribute('aria-pressed', 'true');
  expect(scrolled).toHaveBeenCalledTimes(2);
  await press(screen.getByRole('checkbox', { name: 'Merge views' }));
  await press(screen.getByRole('button', { name: 'Fill the page: Memory' }));
  await pick();
  expect(screen.getByRole('checkbox', { name: 'Merge views' })).toBeChecked();
  expect(screen.getByText('used / size')).toBeInTheDocument();
  expect(scrolled).toHaveBeenCalledTimes(3);
});

const folder = (path: string, bytes: number, isDir = true) => ({ name: path.split('/').at(-1), path, bytes, isDir });
const PROJECTS = [1, 2, 3, 4, 5, 6, 7].map((n) => ({
  id: `p${String(n)}`,
  name: `P${String(n)}`,
  status: null,
  bytes: GB / n,
  ringBytes: GB / n,
  folders: [{ path: `/home/demo/p${String(n)}`, name: `p${String(n)}`, bytes: GB / n, isRoot: true, inside: null, alsoIn: [] }],
}));
const legend = () => [...document.querySelectorAll('.pm-legend-sub .pm-legend-name')].map((el) => el.childNodes.item(el.querySelector('.pm-legend-chevron') ? 1 : 0).textContent);

test('the disk that fills the page goes through the folders of every project, as deep as they go', async () => {
  api.getProjectDiskUsage.mockResolvedValue({ ok: true, measuring: false, measuredAt: 1, projects: PROJECTS, totalBytes: 5 * GB });
  const inside: Record<string, unknown[]> = {
    '/home/demo/p7': [folder('/home/demo/p7/src', GB / 8), folder('/home/demo/p7/a.txt', GB / 100, false)],
    '/home/demo/p7/src': [folder('/home/demo/p7/src/api', GB / 9)],
  };
  api.getDiskFolderChildren.mockImplementation((dir: string) => Promise.resolve({ ok: true, entries: inside[dir], others: { count: 0, bytes: 0 } }));
  await open('RAM');
  await press(screen.getByRole('button', { name: 'Fill the page: Disk' }));
  await press(screen.getByText('2 other projects'));
  expect(legend()).toEqual(['P6', 'P7']);
  await press(screen.getByText('P7'));
  expect(legend()).toEqual(['P6', 'P7', 'p7']);
  await press(screen.getByText('p7'));
  await press(screen.getByText('src'));
  expect(legend()).toEqual(['P6', 'P7', 'p7', 'src', 'api', 'a.txt']);
  expect(callsOf(api.getDiskFolderChildren).map((call) => String(call[0]))).toEqual(['/home/demo/p7', '/home/demo/p7/src']);
  await press(screen.getByText('P7'));
  expect(legend()).toEqual(['P6', 'P7']);
});

test('the code graphs of the ring do not open as the other files do', async () => {
  api.getProjectDiskUsage.mockResolvedValue({ ok: true, measuring: false, measuredAt: 1, projects: PROJECTS, totalBytes: 5 * GB });
  await open('RAM');
  const row = (name: string) => screen.getByText(name).closest('li');
  expect(row('Code graphs')).not.toHaveAttribute('data-expand');
  expect(row('Other files')).toHaveAttribute('data-expand');
});

test('the ring has the graphs, and the card says how much of them can go', async () => {
  await open();
  const ring = must(screen.getByRole('img', { name: /^Disk: / }).closest<HTMLElement>('.pm-card'));
  expect(within(ring).getByText('Code graphs').closest('li')).toHaveTextContent('12.8 GB');
  expect(summary().getByText('12.8 GB')).toBeInTheDocument();
  expect(summary().getByRole('img')).toHaveAccessibleName('In your projects 2.8 GB, Not in a project 1.0 GB, Folder gone 9.0 GB');
  expect(summary().getByRole('button', { name: 'Free 9.0 GB…' })).toBeInTheDocument();
});

test('the list has what to review first, then the projects, the largest on top', async () => {
  await open();
  const titles = list()
    .getAllByRole('button', { expanded: false })
    .map((b) => b.querySelector('.pm-graph-title')?.textContent);
  expect(titles).toEqual(['Folder gone', 'Not in a project', 'Shop', 'Api']);
  const shop = list().getByRole('button', { name: /^Shop/ });
  expect(shop.closest('.pm-graph-row')).toHaveTextContent('2.3 GB');
  expect(shop.closest('.pm-graph-row')).toHaveTextContent('2 graphs');
  await press(shop);
  expect(list().getByText('/home/demo/shop/docs')).toBeInTheDocument();
  await press(list().getByRole('button', { name: /^Shop/ }));
  expect(list().queryByText('/home/demo/shop/docs')).toBeNull();
});

test('freeing the space deletes the graphs whose folder is gone, after a yes', async () => {
  await open();
  vi.mocked(window.confirm).mockReturnValueOnce(false);
  await press(summary().getByRole('button', { name: 'Free 9.0 GB…' }));
  expect(api.deleteGraphs).not.toHaveBeenCalled();
  expect(confirmed()).toContain('Delete 2 code graphs and free 9.0 GB?');
  expect(confirmed()).toContain('Their folders are no longer on this computer, so nothing uses them.');

  let finish: (answer: unknown) => void = () => {};
  api.deleteGraphs.mockReturnValue(
    new Promise((resolve) => {
      finish = resolve;
    }),
  );
  await press(summary().getByRole('button', { name: 'Free 9.0 GB…' }));
  expect(api.deleteGraphs).toHaveBeenCalledWith('gone', ['old-1', 'old-2']);
  expect(summary().getByRole('button', { name: 'Deleting…' })).toBeDisabled();
  expect(list().getByRole('button', { name: 'Delete all: Folder gone' })).toBeDisabled();

  api.getGraphUsage.mockResolvedValue(usageOf(GRAPHS.slice(2)));
  await act(async () => {
    finish({ ok: true, deleted: ['old-1', 'old-2'], freedBytes: 9 * GB, failed: [], skipped: [] });
    await vi.advanceTimersByTimeAsync(0);
  });
  expect(summary().getByText('Nothing to clean up')).toBeInTheDocument();
  expect(list().queryByText('Folder gone')).toBeNull();
  expect(window.alert).not.toHaveBeenCalled();
});

test('one graph can go, with what that means for its folder', async () => {
  await open();
  api.deleteGraphs.mockResolvedValue({ ok: true, deleted: ['notes'], freedBytes: GB, failed: [], skipped: [] });
  await press(list().getByRole('button', { name: /^Not in a project/ }));
  await press(list().getByRole('button', { name: 'Delete notes' }));
  expect(api.deleteGraphs).toHaveBeenLastCalledWith('loose', ['notes']);
  expect(confirmed()).toContain('Delete the code graph of “notes” and free 1.0 GB?');
  expect(confirmed()).toContain('comes back when the folder is indexed again');

  await press(list().getByRole('button', { name: /^Api/ }));
  await press(list().getByRole('button', { name: 'Delete api' }));
  expect(api.deleteGraphs).toHaveBeenLastCalledWith('project', ['api']);
  expect(confirmed()).toContain('agents work without it');

  await press(list().getByRole('button', { name: /^Folder gone/ }));
  await press(list().getByRole('button', { name: 'Delete old-1' }));
  expect(confirmed()).toContain('Its folder is no longer on this computer, so nothing uses it.');
});

test('a whole group to review can go, and a folder with two graphs says so', async () => {
  const twice = [graph('notes', '/home/demo/notes', GB, { state: 'loose' }), graph('notes-2', '/home/demo/notes', GB, { state: 'loose' })];
  api.getGraphUsage.mockResolvedValue(usageOf(twice));
  api.deleteGraphs.mockResolvedValue({ ok: true, deleted: ['notes', 'notes-2'], freedBytes: 2 * GB, failed: [], skipped: [] });
  await open();
  expect(list().queryByText('Projects')).toBeNull();
  expect(summary().getByText('Nothing to clean up')).toBeInTheDocument();
  await press(list().getByRole('button', { name: /^Not in a project/ }));
  expect(list().getAllByText('Indexed twice')).toHaveLength(2);
  await press(list().getByRole('button', { name: 'Delete all: Not in a project' }));
  expect(api.deleteGraphs).toHaveBeenCalledWith('loose', ['notes', 'notes-2']);
  expect(confirmed()).toContain('Each one comes back when its folder is indexed again.');
});

test('a graph on its way out says so, and with only projects there is nothing to review', async () => {
  api.getGraphUsage.mockResolvedValue(usageOf([ofProject('api', '/home/demo/api', GB, 'Api')]));
  await open();
  expect(list().queryByText('To review')).toBeNull();
  await press(list().getByRole('button', { name: /^Api/ }));
  api.deleteGraphs.mockReturnValue(new Promise(() => {}));
  await press(list().getByRole('button', { name: 'Delete api' }));
  expect(list().getByRole('button', { name: 'Delete api' })).toHaveTextContent('Deleting…');
  expect(list().getByRole('button', { name: 'Re-index api' })).toBeDisabled();
});

test('what could not be deleted is told', async () => {
  await open();
  const free = () => press(summary().getByRole('button', { name: 'Free 9.0 GB…' }));
  api.deleteGraphs.mockResolvedValue({ ok: true, deleted: ['old-1'], freedBytes: 6 * GB, failed: [{ name: 'old-2', error: 'in use' }], skipped: [] });
  await free();
  expect(window.alert).toHaveBeenLastCalledWith('1 of 2 code graphs could not be deleted.\n\nold-2: in use');
  api.deleteGraphs.mockResolvedValue({ ok: true, deleted: [], freedBytes: 0, failed: [], skipped: ['old-1', 'old-2'] });
  await free();
  expect(window.alert).toHaveBeenLastCalledWith('2 of 2 code graphs could not be deleted.\n\nold-1: it changed in the meantime\nold-2: it changed in the meantime');
  api.deleteGraphs.mockResolvedValue({ ok: false, error: 'down' });
  await free();
  expect(window.alert).toHaveBeenLastCalledWith('down');
  api.deleteGraphs.mockRejectedValue(new Error('closed'));
  await free();
  expect(window.alert).toHaveBeenLastCalledWith('closed');
  expect(summary().getByRole('button', { name: 'Free 9.0 GB…' })).toBeEnabled();
});

test("a project's folder can be indexed again, a folder inside one cannot", async () => {
  await open();
  await press(list().getByRole('button', { name: /^Shop/ }));
  expect(list().queryByRole('button', { name: 'Re-index docs' })).toBeNull();
  let finish: (answer: unknown) => void = () => {};
  api.reindexGraph.mockReturnValue(
    new Promise((resolve) => {
      finish = resolve;
    }),
  );
  await press(list().getByRole('button', { name: 'Re-index shop' }));
  expect(api.reindexGraph).toHaveBeenCalledWith('shop');
  expect(list().getByRole('button', { name: 'Re-index shop' })).toHaveTextContent('Indexing…');
  expect(list().getByRole('button', { name: 'Re-index shop' })).toBeDisabled();
  await act(async () => {
    finish({ ok: true });
    await vi.advanceTimersByTimeAsync(0);
  });
  expect(list().getByRole('button', { name: 'Re-index shop' })).toBeEnabled();
  expect(window.alert).not.toHaveBeenCalled();
  api.reindexGraph.mockResolvedValue({ ok: false, error: 'too big' });
  await press(list().getByRole('button', { name: 'Re-index shop' }));
  expect(window.alert).toHaveBeenLastCalledWith('too big');
});

test('the graphs are asked for with each refresh, and measured again with the projects', async () => {
  await open();
  api.getGraphUsage.mockClear();
  await act(async () => {
    await vi.advanceTimersByTimeAsync(3000);
  });
  expect(api.getGraphUsage).toHaveBeenCalledWith(false);
  await press(screen.getByRole('button', { name: 'Measure again' }));
  expect(api.getGraphUsage).toHaveBeenLastCalledWith(true);
});

test('it says when the graphs are being measured, when there is no CBM, and when CBM cannot answer', async () => {
  api.getGraphUsage.mockResolvedValue(usageOf(null, { measuring: true, measuredAt: null }));
  await open();
  expect(summary().getByText('Measuring the code graphs…')).toBeInTheDocument();
  expect(screen.queryByRole('region', { name: 'Code graphs by project' })).toBeNull();
  const next = async (usage: GraphUsage) => {
    api.getGraphUsage.mockResolvedValue(usage);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(3000);
    });
  };
  await next(usageOf(null, { error: { code: 'cbm-missing', message: 'x' } }));
  expect(summary().getByText(/codebase-memory-mcp is not installed/)).toBeInTheDocument();
  await next(usageOf(null, { error: { code: null, message: 'daemon busy' } }));
  expect(summary().getByText('Could not read the code graphs: daemon busy')).toBeInTheDocument();
  await next(usageOf([]));
  expect(summary().getByText('There are no code graphs on this computer.')).toBeInTheDocument();
  api.getGraphUsage.mockRejectedValue(new Error('closing'));
  await act(async () => {
    await vi.advanceTimersByTimeAsync(3000);
  });
  expect(summary().getByText('There are no code graphs on this computer.')).toBeInTheDocument();
});

test('the graphs are grouped by what can be done with them', () => {
  const { review, projects, bytes } = groupGraphs(GRAPHS);
  expect(review.map((g) => [g.key, g.graphs.length])).toEqual([
    ['gone', 2],
    ['loose', 1],
  ]);
  expect(projects.map((g) => [g.title, g.note, g.bytes])).toEqual([
    ['Shop', 'shop, docs', 2.25 * GB],
    ['Api', 'api', 0.5 * GB],
  ]);
  expect(bytes).toEqual({ project: 2.75 * GB, loose: GB, gone: 9 * GB });
  expect(graphTitle({ path: 'C:\\work\\shop\\' })).toBe('shop');
  expect(graphTitle({ path: '/' })).toBe('/');
  const twice = [graph('a', '/x', 1), graph('b', '/x', 1), graph('c', '/y', 1)];
  expect([...indexedTwice(twice)]).toEqual(['/x']);
});

test('in the ring the graphs come first, out of the files that are in no project', () => {
  const slice = (key: string, bytes: number, label = key) => ({ key, kind: 'used' as const, label, bytes, color: '#fff' });
  const brief = (slices: { key: string; label: string; bytes: number }[]) => slices.map((s) => [s.key, s.label, s.bytes]);
  const rings = [slice('project:a', 300), slice('other-files', 500, 'Other files'), slice('free', 200)];
  expect(brief(withGraphs(rings, 100))).toEqual([
    ['graphs', 'Code graphs', 100],
    ['project:a', 'project:a', 300],
    ['other-files', 'Other files', 400],
    ['free', 'free', 200],
  ]);
  expect(brief(withGraphs([slice('used', 800, 'Used'), slice('free', 200)], 100)), 'the projects are still being measured').toEqual([
    ['graphs', 'Code graphs', 100],
    ['used', 'Other files', 700],
    ['free', 'free', 200],
  ]);
  expect(brief(withGraphs([slice('other-files', 40), slice('free', 60)], 100))[0], 'never more than there is').toEqual(['graphs', 'Code graphs', 40]);
  expect(withGraphs(rings, null)).toBe(rings);
});

test('a delete says what goes, for one graph and for more, and what it could not do', () => {
  const format = (bytes: number) => `${bytes}B`;
  const graph = (name: string, bytes: number): Graph => ({ name, path: `/work/${name}`, bytes, state: 'gone', projectId: null, projectName: null, folder: null });
  const one = deleteQuestion([graph('shop', 5)], 'loose', format);
  expect(one.title).toBe('Delete the code graph of “shop” and free 5B?');
  expect(one.text).toMatch(/^It comes back when the folder is indexed again\.\n\nThe index goes, .* Your files are not touched\.$/);
  const two = deleteQuestion([graph('shop', 5), graph('blog', 7)], 'gone', format);
  expect(two.title).toBe('Delete 2 code graphs and free 12B?');
  expect(two.text).toContain('Their folders are no longer on this computer');
  expect(notDeleted({ ok: false, error: 'It is busy' }, 2)).toBe('It is busy');
  expect(notDeleted({ ok: true, deleted: ['a', 'b'], freedBytes: 12, failed: [], skipped: [] }, 2)).toBe('');
  expect(notDeleted({ ok: true, deleted: [], freedBytes: 0, failed: [{ name: 'a', error: 'locked' }], skipped: ['b'] }, 2)).toBe('2 of 2 code graphs could not be deleted.\n\na: locked\nb: it changed in the meantime');
});
