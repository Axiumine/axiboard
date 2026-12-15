// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the Task Manager's disk legend lists under a ring slice: a project's
// folders, the projects behind "N other projects", and the disk under "Other
// files". A folder opens to its ten largest entries, and so does each folder
// in them, as deep as the user goes.
import * as React from 'react';
import { CHEVRON } from './chevron';
import { DIR_PREFIX } from './disk-dirs';
import type { Snapshot } from './controller';
import type * as UsageChartModule from '../../../../shared/src/usage-chart';
import type { DiskDirState, DiskEntry, ProcessUsage } from './types';

type Format = (bytes: number) => string;
/** What the rows need: the window's state and how sizes are written. */
type Context = { snap: Snapshot; format: Format };
type SliceLike = Pick<UsageChartModule.Slice, 'kind' | 'project' | 'projects'>;

const INDENT = 22;
const INDENT_STEP = 14;

type RowProps = {
  name: string;
  /** undefined: no size to show; null: it could not be measured. */
  bytes: number | null | undefined;
  note: string;
  title: string;
  depth: number;
  /** The id of what the row opens, when it opens: a folder, or a project behind "N other projects". */
  opens: string | null;
  open: boolean;
  format: Format;
};

function sizeText(bytes: number | null | undefined, format: Format): string {
  if (bytes === undefined) return '';
  return bytes === null ? '—' : format(bytes);
}

/** A row under a ring slice: a folder has a chevron and opens on a click. */
function DiskRow({ name, bytes, note, title, depth, opens, open, format }: Readonly<RowProps>): React.ReactElement {
  const attrs = opens ? { 'data-expand': opens, 'aria-expanded': open, tabIndex: 0 } : {};
  const style = depth ? { paddingLeft: INDENT + depth * INDENT_STEP } : undefined;
  return (
    <li className={`pm-legend-sub${opens ? ' pm-legend-dir' : ''}`} title={title || undefined} style={style} {...attrs}>
      <span></span>
      <span className="pm-legend-name">
        {opens ? <span className={`pm-legend-chevron${open ? ' open' : ''}`} dangerouslySetInnerHTML={{ __html: CHEVRON }}></span> : null}
        {!opens && depth ? <span className="pm-legend-chevron pm-legend-chevron-none"></span> : null}
        {name}{note ? <span className="pm-legend-note">{note}</span> : null}
      </span>
      <span className="pm-legend-value">{sizeText(bytes, format)}</span>
      <span></span>
    </li>
  );
}

const isOpen = (ctx: Context, dir: string): boolean => ctx.snap.openLegend.has(`${DIR_PREFIX}${dir}`);

/** A line that is not an entry: "Measuring…", "Could not read it", "Empty", "N more". */
function noteRow({ key, name, bytes, depth }: { key: string; name: string; bytes: number | undefined; depth: number }, ctx: Context): React.ReactElement {
  return <DiskRow key={key} name={name} bytes={bytes} note="" title="" depth={depth} opens={null} open={false} format={ctx.format} />;
}

function statusLabel(state: DiskDirState): string | null {
  if (state.entries.length) return null;
  if (state.status === 'loading') return 'Measuring…';
  if (state.status === 'error') return 'Could not read it';
  return 'Empty';
}

function entryRows(ctx: Context, entry: DiskEntry, depth: number): React.ReactElement[] {
  const dir = entry.isDir ? entry.path : null;
  const open = dir !== null && isOpen(ctx, dir);
  const note = entry.hasProjects ? 'includes projects' : '';
  const row = <DiskRow key={entry.path} name={entry.name} bytes={entry.bytes} note={note} title={entry.path} depth={depth} opens={dir === null ? null : `${DIR_PREFIX}${dir}`} open={open} format={ctx.format} />;
  return open ? [row, ...insideRows(ctx, entry.path, depth + 1)] : [row];
}

/** What an opened folder holds: its largest entries, the rest in one line, and the opened ones inside it. */
function insideRows(ctx: Context, dir: string, depth: number): React.ReactElement[] {
  const state = ctx.snap.diskDirs.get(dir);
  if (!state) return [];
  const status = statusLabel(state);
  const rows = status === null ? [] : [noteRow({ key: `${dir}|status`, name: status, bytes: undefined, depth }, ctx)];
  rows.push(...state.entries.flatMap(entry => entryRows(ctx, entry, depth)));
  if (state.others.count > 0) rows.push(noteRow({ key: `${dir}|others`, name: `${state.others.count} more`, bytes: state.others.bytes, depth }, ctx));
  return rows;
}

function folderNote(folder: UsageChartModule.ProjectFolderSize): string {
  const notes: string[] = [];
  if (folder.isRoot) notes.push('project folder');
  if (folder.inside) notes.push(`inside ${folder.inside}`);
  if (folder.alsoIn.length) notes.push(`also in ${folder.alsoIn.join(', ')}`);
  return notes.join(' · ');
}

function projectRows(ctx: Context, project: UsageChartModule.ProjectSize, depth = 0): React.ReactElement[] {
  return project.folders.flatMap((folder, i) => {
    const open = isOpen(ctx, folder.path);
    const row = <DiskRow key={`${project.id}|${i}`} name={folder.name} bytes={folder.bytes} note={folderNote(folder)} title={folder.path} depth={depth} opens={`${DIR_PREFIX}${folder.path}`} open={open} format={ctx.format} />;
    return open ? [row, ...insideRows(ctx, folder.path, depth + 1)] : [row];
  });
}

/** A project behind "N other projects": it opens to its folders, as the ones drawn one by one do. */
function otherProjectRows(ctx: Context, project: UsageChartModule.ProjectSize): React.ReactElement[] {
  const id = `project:${project.id}`;
  const open = ctx.snap.openLegend.has(id);
  const row = <DiskRow key={id} name={project.name} bytes={project.bytes} note="" title="" depth={0} opens={id} open={open} format={ctx.format} />;
  return open ? [row, ...projectRows(ctx, project, 1)] : [row];
}

/**
 * The rows under a ring slice, or null when it has none: a project's folders,
 * the projects behind "N other projects", or the first disk under "Other files".
 */
export function diskDetails(data: ProcessUsage, snap: Snapshot, format: Format) {
  const ctx: Context = { snap, format };
  return (slice: SliceLike): React.ReactElement[] | null => {
    if (slice.project) return projectRows(ctx, slice.project);
    if (slice.projects) return slice.projects.flatMap(project => otherProjectRows(ctx, project));
    const mount = data.disks?.[0]?.mount;
    return slice.kind === 'other-files' && mount ? insideRows(ctx, mount, 0) : null;
  };
}
