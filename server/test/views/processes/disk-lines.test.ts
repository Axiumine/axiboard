// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { ProjectDiskUsage } from '@axiboard/shared/remote/dto-actions';
import { diskHead, diskLines, measuredText, otherDiskLine, projectLines, type DiskShown } from '../../../src/views/processes/disk-lines';

const GB = 1024 ** 3;
const disk = { name: 'root', mount: '/', totalBytes: 100 * GB, freeBytes: 50 * GB, primary: true };
const folder = { path: '/work/a', name: 'a', bytes: 20 * GB, isRoot: true, inside: null, alsoIn: [] };
const projects: ProjectDiskUsage = { ok: true, measuring: false, measuredAt: 1000, totalBytes: 20 * GB, projects: [{ id: 'p', name: 'Alpha', status: null, bytes: 30 * GB, ringBytes: 20 * GB, folders: [folder] }] };
const shown = (patch: Partial<DiskShown> = {}): DiskShown => ({ disk, platform: 'linux', projects, graphBytes: null, lists: true, view: { open: new Set(), dirs: new Map(), mount: '/' }, ...patch });

test('the parts of the disk, the ones with folders openable', () => {
  const lines = diskLines(shown({ graphBytes: GB }));
  assert.deepEqual(
    lines.map((line) => [line.name, line.value, line.note, line.toggle]),
    [
      ['Code graphs', '1.0 GB', '', null],
      ['Alpha', '30.0 GB', 'shared', 'disk:project:p'],
      ['Other files', '29.0 GB', '', 'disk:other-files'],
      ['Free', '50.0 GB', '', null],
    ],
  );
  assert.equal(lines[1]?.share, '30%');
  assert.equal(lines[1].open, false);
});

test('an open part is followed by its folders', () => {
  const dirs = new Map([['/', { status: 'ready' as const, limit: 10, at: 0, others: { count: 0, bytes: 0 }, entries: [{ path: '/x', name: 'x', bytes: null, isDir: true }] }]]);
  const view = { open: new Set(['disk:project:p', 'disk:other-files']), dirs, mount: '/' };
  const lines = diskLines(shown({ view })).filter((line) => line.depth > 0);
  assert.deepEqual(
    lines.map((line) => [line.name, line.value, line.note, line.toggle, line.depth]),
    [
      ['a', '20.0 GB', 'project folder', 'dir:/work/a', 1],
      ['x', '—', '', 'dir:/x', 1],
    ],
  );
  const old = diskLines(shown({ view, lists: false })).filter((line) => line.depth > 0);
  assert.equal(old[0]?.toggle, null);
});

test('a row with no size shows none, and a disk without projects opens nothing', () => {
  const view = { open: new Set(['disk:other-files']), dirs: new Map([['/', { status: 'loading' as const, limit: 10, at: 0, others: { count: 0, bytes: 0 }, entries: [] }]]), mount: '/' };
  assert.deepEqual(diskLines(shown({ view })).find((line) => line.name === 'Measuring…')?.value, '');
  const plain = diskLines(shown({ projects: null, view: { open: new Set(), dirs: new Map(), mount: null } }));
  assert.deepEqual(
    plain.map((line) => [line.name, line.toggle]),
    [
      ['Used', null],
      ['Free', null],
    ],
  );
});

test('the figures of a disk, and how close to full it is', () => {
  assert.deepEqual(diskHead(disk, 'linux'), { value: '50.0 GB / 100 GB', percent: '50%', free: '50.0 GB free on root', warning: null });
  assert.equal(diskHead({ ...disk, freeBytes: 15 * GB }, 'linux').warning, 'Low on space');
  assert.equal(diskHead({ ...disk, freeBytes: GB }, 'linux').warning, 'Almost full');
  assert.equal(diskHead({ ...disk, totalBytes: 0, freeBytes: 0 }, 'linux').percent, '—');
  assert.equal(otherDiskLine(disk, 'linux'), 'root: 50.0 GB free of 100 GB · 50% used');
});

test('says when the projects were measured', () => {
  assert.equal(measuredText(null, 0), null);
  assert.equal(measuredText({ ...projects, measuredAt: null }, 0), null);
  assert.equal(measuredText(projects, 1000), 'Projects measured just now');
  assert.equal(measuredText({ ...projects, measuring: true }, 0), 'Measuring the projects again…');
  assert.equal(measuredText({ ...projects, measuring: true, projects: null }, 0), 'Measuring the projects (their folder and attached folders)…');
});

test('the folders of one project, each openable', () => {
  const [project] = projects.projects ?? [];
  assert.ok(project);
  const view = { open: new Set<string>(), dirs: new Map<string, never>(), mount: null };
  assert.deepEqual(
    projectLines(project, { platform: 'linux', view, lists: true }).map((line) => [line.name, line.value, line.depth, line.toggle]),
    [['a', '20.0 GB', 0, 'dir:/work/a']],
  );
  assert.equal(projectLines(project, { platform: 'linux', view, lists: false })[0]?.toggle, null);
});
