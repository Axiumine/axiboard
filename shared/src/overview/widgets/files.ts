// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// widgets/files.ts — the widgets of the project's files: the latest, the ones the user added or pinned, and how its memory
// and its brief begin.
//
// Shared with the phone app (@axiboard/shared): no DOM, no Node.
import { CATALOG } from '../catalog';
import { baseName } from '../paths';
import type { AddedSource, BriefSource, MemoryFileSource, PinnedFile, PinnedSource, ProjectFile, RecentSource } from '../sources-files';
import type { Row, WidgetView } from '../types';
import { fromSources } from '../view-state';
import { agoText } from '../when';
import type { WidgetDef } from '../widget';
import { countOf } from './session-words';

/** The folder of a path from the project's folder; empty for a file at its top. */
const folderOf = (path: string): string => path.slice(0, path.length - baseName(path).length).replace(/[\\/]$/, '');

function fileRow({ path, at }: ProjectFile, now: number, folder: string = folderOf(path)): Row {
  return { key: path, icon: 'file', text: baseName(path), ...(folder && { detail: folder }), meta: agoText(at, now), open: { op: 'open-file', path } };
}

function recentView({ files, isPart, hasMore }: RecentSource, now: number): WidgetView {
  if (!files.length) return { state: 'empty', text: 'No recent files' };
  return {
    state: 'ready',
    body: { kind: 'rows', rows: files.map((file) => fileRow(file, now)) },
    total: files.length + (hasMore ? 1 : 0),
    ...((hasMore || isPart) && { isLeast: true }),
    ...(isPart && { note: 'Too many files to look at all of them' }),
  };
}

const recentfiles: WidgetDef = {
  ...CATALOG.recentfiles,
  sources: ['recent'],
  shape: 'rows',
  view: (input) => fromSources(input, ['recent'], ({ recent }) => recentView(recent, input.now)),
};

/** The latest files added, for its own shape in both apps: they are all in one folder, which the place for files names. */
const addedRows = ({ files }: AddedSource, now: number): Row[] => files.map((file) => fileRow(file, now, ''));

/** Its place for files is there with none too, so it is never empty. */
const addedView = ({ total }: AddedSource): WidgetView => ({ state: 'ready', body: { kind: 'own' }, ...(total > 0 && { count: countOf(total, 'file') }) });

const added: WidgetDef = {
  ...CATALOG.added,
  sources: ['added'],
  shape: 'own',
  view: (input) => fromSources(input, ['added'], ({ added: source }) => addedView(source)),
};

function pinnedRow({ path, folder, isAway }: PinnedFile): Row {
  return {
    key: path,
    icon: 'file',
    text: baseName(path),
    ...(folder && { detail: folder }),
    ...(isAway && { state: 'out of reach', tone: 'warn' }),
    open: { op: 'open-file', path },
  };
}

function pinnedView({ files }: PinnedSource): WidgetView {
  if (!files.length) return { state: 'empty', text: 'No pinned files' };
  return { state: 'ready', body: { kind: 'rows', rows: files.map(pinnedRow) }, count: String(files.length), total: files.length };
}

const pinned: WidgetDef = {
  ...CATALOG.pinned,
  sources: ['pinned'],
  shape: 'rows',
  view: (input) => fromSources(input, ['pinned'], ({ pinned: source }) => pinnedView(source)),
};

function memoryView({ entries, lines }: MemoryFileSource): WidgetView {
  // With something in it and nothing to show, all that it has is marked as superseded.
  if (!entries.length) return { state: 'empty', text: lines === 0 ? 'No memory yet' : 'Nothing current in memory.md' };
  return {
    state: 'ready',
    body: { kind: 'text', lines: entries.flatMap(({ title, text }) => [{ text: title, strong: true }, ...(text ? [{ text }] : [])]) },
    count: ['memory.md', ...(lines === null ? [] : [countOf(lines, 'line')])].join(' · '),
  };
}

const memorymd: WidgetDef = {
  ...CATALOG.memorymd,
  sources: ['memoryFile'],
  shape: 'text',
  opens: { op: 'write-file', name: 'memory.md' },
  view: (input) => fromSources(input, ['memoryFile'], ({ memoryFile }) => memoryView(memoryFile)),
};

function briefView({ lines }: BriefSource): WidgetView {
  if (!lines.length) return { state: 'empty', text: 'No brief yet', act: { label: 'Write one', action: { op: 'write-file', name: 'CLAUDE.md' } } };
  return { state: 'ready', body: { kind: 'text', lines }, count: 'CLAUDE.md' };
}

const brief: WidgetDef = {
  ...CATALOG.brief,
  sources: ['brief'],
  shape: 'text',
  opens: { op: 'write-file', name: 'CLAUDE.md' },
  view: (input) => fromSources(input, ['brief'], ({ brief: source }) => briefView(source)),
};

export { added, addedRows, brief, memorymd, pinned, recentfiles };
