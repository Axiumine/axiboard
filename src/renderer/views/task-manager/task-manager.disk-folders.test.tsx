// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The disk legend of the Task Manager, in its window: a folder of a project
// opens to its ten largest entries, and each folder in them opens in turn; so
// does the disk, under "Other files".
// Run: npx vitest run src/renderer/views/task-manager/task-manager.disk-folders.test.tsx
/// <reference types="node" />
process.env.TZ = 'UTC';

import { expect, test } from 'vitest';
import { createRequire } from 'node:module';
import type * as React from 'react';
import type { DiskEntry } from '../../../../shared/src/disk-tree';
import { renderTaskManagerWindow } from './TaskManager';
import { wireSessions } from '../../app/wire/sessions';

wireSessions();

type View = {
  document: Document;
  click(selector: string): Promise<unknown>;
  keydown(selector: string, key: string): Promise<unknown>;
  tick(ms: number): Promise<void>;
  unmount(): Promise<void>;
};
type Golden = {
  missingDeps(): string;
  loadLegacy(opts: object): Promise<{ eval(code: string): unknown; window: Record<string, unknown> & { document: Document } }>;
  renderReact(element: React.ReactElement, opts: object): Promise<View>;
};

const golden = createRequire(import.meta.url)('../../../../testing/golden/index.js') as Golden;
const skip = !!golden.missingDeps();
const TIMEOUT = 60_000;

const NOW = Date.UTC(2026, 0, 1, 15, 30);
const GB = 1024 ** 3;
const MB = 1024 ** 2;

const usage = {
  platform: 'linux',
  sampledAt: NOW - 1000,
  memoryMeasure: 'rss',
  totalMemBytes: 16 * GB,
  usedMemBytes: 4 * GB,
  owners: [],
  disks: [{ name: 'Root', mount: '/', totalBytes: 500e9, freeBytes: 100e9, primary: true }],
};
const projectDisk = {
  ok: true,
  measuring: false,
  measuredAt: NOW,
  totalBytes: 3e9,
  projects: [
    {
      id: 'p1',
      name: 'demo',
      status: null,
      bytes: 3e9,
      ringBytes: 3e9,
      folders: [{ path: '/work/demo', name: 'demo', bytes: 3e9, isRoot: true, inside: null, alsoIn: [] }],
    },
  ],
};

const entry = (dir: string, name: string, bytes: number, isDir = true) => ({ path: `${dir}/${name}`, name, bytes, isDir });
const none = { count: 0, bytes: 0 };
type Listing = { ok: boolean; entries: DiskEntry[]; others: typeof none };
const listing: Partial<Record<string, Listing>> = {
  '/work/demo': {
    ok: true,
    entries: [entry('/work/demo', 'node_modules', 2 * GB), entry('/work/demo', 'dump.sql', 400 * MB, false), entry('/work/demo', 'src', 100 * MB)],
    others: { count: 7, bytes: 20 * MB },
  },
  '/work/demo/node_modules': { ok: true, entries: [entry('/work/demo/node_modules', 'electron', GB)], others: none },
  '/work/demo/src': { ok: true, entries: [], others: none },
  '/': { ok: true, entries: [entry('', 'usr', 20 * GB), { ...entry('', 'work', 3 * GB), hasProjects: true }], others: none },
};

/** A folder's answer, as main cuts it at the limit. */
function upTo({ ok, entries, others }: Listing, limit: number): Listing {
  const rest = entries.slice(limit);
  return { ok, entries: entries.slice(0, limit), others: { count: others.count + rest.length, bytes: others.bytes + rest.length * MB } };
}

/** The window, whose folders answer from `listing`; `asked` collects every question. */
async function open() {
  const asked: [string, boolean, number][] = [];
  const view = await renderTaskManagerWindow<View>(golden, {
    time: NOW,
    results: {
      getProjects: () => Promise.resolve([]),
      getProcessUsage: () => Promise.resolve(usage),
      getProjectDiskUsage: () => Promise.resolve(projectDisk),
      getDiskFolderChildren: (dir: string, again: boolean, limit: number) => {
        asked.push([dir, again, limit]);
        const all = listing[dir];
        return Promise.resolve(all ? upTo(all, limit) : { ok: false });
      },
    },
  });
  const rows = () => [...view.document.querySelectorAll('.pm-legend-sub')].map((li) => li.querySelector('.pm-legend-name')?.textContent);
  const row = (dir: string) => view.document.querySelector<HTMLElement>(`[data-expand="dir:${dir}"]`);
  return { view, asked, rows, row };
}

test('a folder of the disk legend opens to its largest entries, and those open too', { skip, timeout: TIMEOUT }, async () => {
  const { view, asked, rows, row } = await open();
  await view.click('[data-expand^="disk:project"]');
  expect(rows()).toEqual(['demoproject folder']);
  expect(asked).toEqual([]);

  await view.click('[data-expand="dir:/work/demo"]');
  expect(asked).toEqual([['/work/demo', false, 10]]);
  expect(rows()).toEqual(['demoproject folder', 'node_modules', 'dump.sql', 'src', '7 more']);
  expect(row('/work/demo')?.getAttribute('aria-expanded')).toBe('true');
  expect(row('/work/demo/dump.sql'), 'a file does not open').toBeNull();

  await view.click('[data-expand="dir:/work/demo/node_modules"]');
  expect(rows()).toEqual(['demoproject folder', 'node_modules', 'electron', 'dump.sql', 'src', '7 more']);
  expect(row('/work/demo/node_modules/electron')?.style.paddingLeft).toBe(`${22 + 2 * 14}px`);

  // Closed and opened again: the entries are kept, nothing is asked twice.
  await view.click('[data-expand="dir:/work/demo"]');
  expect(rows()).toEqual(['demoproject folder']);
  await view.click('[data-expand="dir:/work/demo"]');
  expect(asked.map((question) => question[0])).toEqual(['/work/demo', '/work/demo/node_modules']);
  await view.unmount();
});

test('the keyboard opens a folder, and an empty or unreadable one says so', { skip, timeout: TIMEOUT }, async () => {
  const { view, rows } = await open();
  await view.click('[data-expand^="disk:project"]');
  await view.keydown('[data-expand="dir:/work/demo"]', 'Enter');
  expect(rows()).toContain('node_modules');
  await view.click('[data-expand="dir:/work/demo/src"]');
  expect(rows()).toEqual(['demoproject folder', 'node_modules', 'dump.sql', 'src', 'Empty', '7 more']);
  await view.click('[data-expand="dir:/work/demo/node_modules"]');
  await view.click('[data-expand="dir:/work/demo/node_modules/electron"]');
  expect(rows()).toContain('Could not read it');
  await view.unmount();
});

test('"Other files" opens the disk, and a folder with projects in it says so', { skip, timeout: TIMEOUT }, async () => {
  const { view, asked, rows } = await open();
  expect(view.document.querySelector('[data-expand="disk:other-files"]')?.getAttribute('aria-expanded')).toBe('false');
  await view.click('[data-expand="disk:other-files"]');
  expect(asked).toEqual([['/', false, 10]]);
  expect(rows()).toEqual(['usr', 'workincludes projects']);
  await view.click('[data-expand="dir:/work"]');
  expect(asked.map((question) => question[0])).toEqual(['/', '/work']);
  await view.click('[data-expand="disk:other-files"]');
  expect(rows()).toEqual([]);
  await view.unmount();
});

test('"Measure again" reads the open folders again and forgets the closed ones', { skip, timeout: TIMEOUT }, async () => {
  const { view, asked } = await open();
  await view.click('[data-expand^="disk:project"]');
  await view.click('[data-expand="dir:/work/demo"]');
  await view.click('[data-expand="dir:/work/demo/node_modules"]');
  await view.click('[data-expand="dir:/work/demo/node_modules"]');
  asked.length = 0;
  await view.click('[data-disk-action="measure"]');
  await view.tick(0);
  expect(asked).toEqual([['/work/demo', true, 10]]);
  await view.click('[data-expand="dir:/work/demo/node_modules"]');
  expect(asked).toEqual([
    ['/work/demo', true, 10],
    ['/work/demo/node_modules', false, 10],
  ]);
  await view.unmount();
});

test('"N more" opens to the next entries, closes again, and stays open when measured again', { skip, timeout: TIMEOUT }, async () => {
  listing['/work/demo'] = { ok: true, entries: Array.from({ length: 130 }, (_, i) => entry('/work/demo', `f${i}`, MB, false)), others: none };
  const { view, asked, rows } = await open();
  await view.click('[data-expand^="disk:project"]');
  await view.click('[data-expand="dir:/work/demo"]');
  expect(rows().slice(-2)).toEqual(['f9', '120 more']);
  await view.click('[data-expand="more:10:/work/demo"]');
  expect(asked.at(-1)).toEqual(['/work/demo', false, 110]);
  expect(rows().slice(10, 13)).toEqual(['f9', '120 more', 'f10']);
  expect(rows().at(-1)).toBe('20 more');
  await view.click('[data-expand="more:110:/work/demo"]');
  expect(rows().at(-1)).toBe('f129');
  asked.length = 0;
  await view.click('[data-disk-action="measure"]');
  await view.tick(0);
  expect(asked).toEqual([['/work/demo', true, 210]]);
  await view.click('[data-expand="more:10:/work/demo"]');
  expect(rows().at(-1)).toBe('120 more');
  await view.unmount();
});
