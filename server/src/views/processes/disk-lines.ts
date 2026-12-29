// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The disk of home and the projects as lines of a list: its parts, and under each open one its folders.
import { diskSliceRows, withoutFolders, type DiskRow, type DiskView } from '@axiboard/shared/disk-tree';
import { withGraphs } from '@axiboard/shared/graph-groups';
import { agoText, diskFill, formatDisk, formatPercent, type Disk } from '@axiboard/shared/process-usage';
import type { ProjectDiskUsage } from '@axiboard/shared/remote/dto-actions';
import { diskSlices, type ProjectSize, type Slice } from '@axiboard/shared/usage-chart';

export interface DiskLine {
  readonly key: string;
  readonly depth: number;
  readonly name: string;
  readonly note: string;
  readonly value: string;
  /** The share of the disk, for a part of it. */
  readonly share: string;
  /** The id to open or close with the disk tree, when the line opens. */
  readonly toggle: string | null;
  readonly open: boolean;
}

export interface DiskShown {
  readonly disk: Disk;
  readonly platform: string;
  readonly projects: ProjectDiskUsage | null;
  /** What the code graphs take together; null when the computer does not say. */
  readonly graphBytes: number | null;
  readonly view: DiskView;
  /** False for a computer too old to list a folder. */
  readonly lists: boolean;
}

/** How the rows under a part, or under a project, are read. */
type Opened = Pick<DiskShown, 'platform' | 'view' | 'lists'>;

function rowsUnder(slice: Pick<Slice, 'kind' | 'project' | 'projects'>, { view, lists }: Opened): DiskRow[] | null {
  const rows = diskSliceRows(slice, view);
  return rows && !lists ? withoutFolders(rows) : rows;
}

/** Nothing where there is no size to show, a dash where it could not be measured. */
function sizeText(bytes: number | null | undefined, platform: string): string {
  if (bytes === undefined) return '';
  return bytes === null ? '—' : formatDisk(bytes, platform);
}

function folderLine(key: string, row: DiskRow, platform: string): DiskLine {
  return { key: `${key}|${row.key}`, depth: row.depth + 1, name: row.name, note: row.note, value: sizeText(row.bytes, platform), share: '', toggle: row.opens, open: row.open };
}

function sliceLines(slice: Slice, shown: DiskShown): DiskLine[] {
  const rows = rowsUnder(slice, shown);
  const id = `disk:${slice.key}`;
  const open = rows !== null && shown.view.open.has(id);
  const bytes = slice.display ?? slice.bytes;
  const line: DiskLine = {
    key: slice.key,
    depth: 0,
    name: slice.label,
    note: bytes > slice.bytes ? 'shared' : '',
    value: formatDisk(bytes, shown.platform),
    share: formatPercent(bytes, shown.disk.totalBytes),
    toggle: rows ? id : null,
    open,
  };
  return [line, ...(open ? rows.map((row) => folderLine(slice.key, row, shown.platform)) : [])];
}

export function diskLines(shown: DiskShown): DiskLine[] {
  const { slices } = diskSlices(shown.disk, { projects: shown.projects?.projects ?? null });
  return withGraphs(slices, shown.graphBytes).flatMap((slice) => sliceLines(slice, shown));
}

/** The folders of one project, each openable. */
export function projectLines(project: ProjectSize, opened: Opened): DiskLine[] {
  // A project's slice always has rows.
  const rows = rowsUnder({ kind: 'project', project }, opened) as DiskRow[];
  return rows.map((row) => ({ ...folderLine(project.id, row, opened.platform), depth: row.depth }));
}

const WARNINGS = { low: null, mid: 'Low on space', high: 'Almost full' } as const;

/** The figures above the parts of the disk. */
export function diskHead(disk: Disk, platform: string): { value: string; percent: string; free: string; warning: 'Almost full' | 'Low on space' | null } {
  const used = Math.max(0, disk.totalBytes - disk.freeBytes);
  return {
    value: `${formatDisk(used, platform)} / ${formatDisk(disk.totalBytes, platform)}`,
    percent: formatPercent(used, disk.totalBytes) || '—',
    free: `${formatDisk(disk.freeBytes, platform)} free on ${disk.name}`,
    warning: WARNINGS[diskFill(disk).level],
  };
}

/** A disk that is not the one of the ring, in one line. */
export function otherDiskLine(disk: Disk, platform: string): string {
  return `${disk.name}: ${formatDisk(disk.freeBytes, platform)} free of ${formatDisk(disk.totalBytes, platform)} · ${String(Math.round(diskFill(disk).used * 100))}% used`;
}

/** When the projects were measured, or that they are being. */
export function measuredText(projects: ProjectDiskUsage | null, now: number): string | null {
  if (projects?.measuring) return projects.projects ? 'Measuring the projects again…' : 'Measuring the projects (their folder and attached folders)…';
  return projects?.measuredAt ? `Projects measured ${agoText(projects.measuredAt, now)}` : null;
}
