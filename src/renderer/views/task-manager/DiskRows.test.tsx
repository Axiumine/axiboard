// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The rows of the disk legend: a project's folders, the ones that open, and the disk.
import * as React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { expect, test } from 'vitest';
import { diskDetails } from './DiskRows';
import type { Snapshot } from './controller';
import type { ProjectFolderSize, ProjectSize } from '../../../../shared/src/usage-chart';
import type { DiskDirState } from '../../../../shared/src/disk-tree';
import type { ProcessUsage } from './types';
import { partly } from '../../../../testing/stand-in';

const format = (bytes: number) => `${bytes}B`;
const data = partly<ProcessUsage>({ disks: [{ name: 'Root', mount: '/', totalBytes: 100, freeBytes: 50 }] });

const folder = (path: string, extra: Partial<ProjectFolderSize> = {}): ProjectFolderSize => ({
  path,
  name: path.split('/').pop() ?? path,
  bytes: 10,
  isRoot: false,
  inside: null,
  alsoIn: [],
  ...extra,
});
const project = (folders: ProjectFolderSize[]): ProjectSize => ({ id: 'p', name: 'demo', status: null, bytes: 10, ringBytes: 10, folders });

const dirState = (state: Partial<DiskDirState>): DiskDirState => ({ status: 'ready', entries: [], others: { count: 0, bytes: 0 }, limit: 10, at: 0, ...state });

function snap(open: string[], dirs: Record<string, DiskDirState>): Snapshot {
  return {
    drawn: true,
    data: null,
    error: null,
    expanded: new Set(),
    stopAsked: new Set(),
    stopInFlight: new Set(),
    killAsked: new Set(),
    activeSlice: null,
    projectDisk: null,
    openLegend: new Set(open.map((dir) => `dir:${dir}`)),
    diskDirs: new Map(Object.entries(dirs)),
    mem: null,
    disk: null,
    layout: { view: 'ram', merged: false, full: null, touched: null },
    graphs: { usage: null, open: new Set(), deleting: new Set(), indexing: new Set() },
  };
}

/** The rows as the page would have them. */
function listed(rows: React.ReactElement[] | null): HTMLLIElement[] {
  const page = new DOMParser().parseFromString(renderToStaticMarkup(<ul>{rows}</ul>), 'text/html');
  return [...page.querySelectorAll('li')];
}

const lines = (rows: React.ReactElement[] | null) => listed(rows).map((li) => li.textContent);

test('a project lists its folders, with what each is, and the ones that open', () => {
  const slice = { kind: 'project' as const, project: project([folder('/work/demo', { isRoot: true, bytes: 300 }), folder('/work/libs', { inside: 'demo', alsoIn: ['blog', 'shop'], bytes: null })]) };
  const rows = listed(diskDetails(data, snap([], {}), format)(slice));
  expect(rows.map((li) => li.textContent)).toEqual(['demoproject folder300B', 'libsinside demo · also in blog, shop—']);
  expect(rows[0]?.getAttribute('data-expand')).toBe('dir:/work/demo');
  expect(rows[0]?.getAttribute('aria-expanded')).toBe('false');
  expect(rows[0]?.getAttribute('title')).toBe('/work/demo');
  expect(rows[0]?.querySelector('.pm-legend-chevron.open')).toBeNull();
});

test('an open folder lists its largest entries, the opened ones inside it, and the rest behind a row that opens', () => {
  const slice = { kind: 'project' as const, project: project([folder('/work/demo')]) };
  const dirs = {
    '/work/demo': dirState({
      entries: [
        { path: '/work/demo/node_modules', name: 'node_modules', bytes: 200, isDir: true },
        { path: '/work/demo/dump.sql', name: 'dump.sql', bytes: null, isDir: false },
        { path: '/work/demo/vendor', name: 'vendor', bytes: 5, isDir: true, hasProjects: true },
      ],
      others: { count: 4, bytes: 12 },
    }),
    '/work/demo/node_modules': dirState({ entries: [{ path: '/work/demo/node_modules/electron', name: 'electron', bytes: 100, isDir: true }] }),
  };
  const rows = listed(diskDetails(data, snap(['/work/demo', '/work/demo/node_modules'], dirs), format)(slice));
  expect(rows.map((li) => li.textContent)).toEqual(['demo10B', 'node_modules200B', 'electron100B', 'dump.sql—', 'vendorincludes projects5B', '4 more12B']);
  expect(rows[0]?.querySelector('.pm-legend-chevron.open')).not.toBeNull();
  expect(rows[1]?.style.paddingLeft).toBe('36px');
  expect(rows[2]?.style.paddingLeft).toBe('50px');
  expect(rows[3]?.querySelector('.pm-legend-chevron-none'), 'a file has room for the chevron').not.toBeNull();
  expect(rows[3]?.getAttribute('data-expand'), 'a file does not open').toBeNull();
  expect(rows[5]?.getAttribute('data-expand')).toBe('more:10:/work/demo');
  expect(rows[5]?.getAttribute('aria-expanded')).toBe('false');
});

test('a folder being read, unreadable or empty says so; one never asked lists nothing', () => {
  const slice = { kind: 'project' as const, project: project([folder('/a'), folder('/b'), folder('/c'), folder('/d')]) };
  const dirs = {
    '/a': dirState({ status: 'loading' }),
    '/b': dirState({ status: 'error' }),
    '/c': dirState({}),
  };
  expect(lines(diskDetails(data, snap(['/a', '/b', '/c', '/d'], dirs), format)(slice))).toEqual(['a10B', 'Measuring…', 'b10B', 'Could not read it', 'c10B', 'Empty', 'd10B']);
});

test('a loading folder keeps listing the entries it had', () => {
  const slice = { kind: 'project' as const, project: project([folder('/a')]) };
  const dirs = { '/a': dirState({ status: 'loading', entries: [{ path: '/a/x', name: 'x', bytes: 1, isDir: false }] }) };
  expect(lines(diskDetails(data, snap(['/a'], dirs), format)(slice))).toEqual(['a10B', 'x1B']);
});

test('the projects behind "other projects" are listed by name and size', () => {
  const slice = { kind: 'other-projects' as const, projects: [project([]), { ...project([]), name: 'blog', bytes: 7 }] };
  expect(lines(diskDetails(data, snap([], {}), format)(slice))).toEqual(['demo10B', 'blog7B']);
});

test('"Other files" lists the first disk, and a slice with nothing to open lists nothing', () => {
  const dirs = { '/': dirState({ entries: [{ path: '/usr', name: 'usr', bytes: 90, isDir: true }] }) };
  const other = { kind: 'other-files' as const };
  expect(lines(diskDetails(data, snap([], dirs), format)(other))).toEqual(['usr90B']);
  expect(diskDetails({ ...data, disks: [] }, snap([], dirs), format)(other)).toBeNull();
  expect(diskDetails(partly<ProcessUsage>({}), snap([], dirs), format)(other)).toBeNull();
  expect(diskDetails(data, snap([], dirs), format)({ kind: 'free' })).toBeNull();
});
