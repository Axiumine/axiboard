// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// "Browse project files" of a session, as the desktop's panel has it: the tree of the session's own folder, a worktree
// or a subfolder too, also for a session of no project. The folder is read with the computer's channel: a phone's list
// takes a project's folders alone. A row is renamed in any folder, and goes to the Trash in a project's folders.
import { foldersToList, parentRelative, treeRows, type TreeRow } from '@axiboard/shared/files-tree';
import type { FileEntry } from '@axiboard/shared/remote/dto-files';
import { basename } from 'node:path';
import { useContext, useEffect, useState, type ReactNode } from 'react';
import type { Link } from '../../link/link';
import { showsOf } from '../../ui/agent-shows';
import { useCopy } from '../../ui/clipboard';
import type { KeyBinding, ViewProps } from '../../ui/contract';
import { messageOf, useKeys, useLoaded, useShell } from '../../ui/hooks';
import { List } from '../../ui/list';
import { PreferencesContext } from '../../ui/preferences';
import { isRecord } from '../../ui/record';
import { Message, State } from '../../ui/state';
import { folderOf, projectOf, sessionOf } from '../../ui/target';
import { whoKeys } from '../agents/file-agents';
import { useTheme } from '../../ui/theme';
import { renameTo, trashEntries, type Explorer } from './tree-commands';
import { useRowMenu } from './session-menu';
import { treeRow, type Listings } from './tree-data';

const textOf = (value: unknown): string => (typeof value === 'string' ? value : '');

/** An entry as the computer lists it. */
function entryOf(listed: unknown): FileEntry[] {
  const { name, relativePath, type, size, viewable, previewType } = isRecord(listed) ? listed : {};
  if (typeof name !== 'string' || typeof relativePath !== 'string') return [];
  const kind = type === 'directory' || type === 'file' ? type : 'other';
  return [{ name, relativePath, type: kind, size: typeof size === 'number' ? size : 0, viewable: viewable === true, previewType: textOf(previewType) || null }];
}

async function listFolder(link: Link, root: string, folder: string): Promise<FileEntry[]> {
  const listing = await link.computer('list-project-directory', root, folder);
  if (!listing?.ok) throw new Error(listing?.error ?? 'Unable to load files');
  return listing.entries.flatMap(entryOf);
}

/** The root and every open folder. A folder that is gone shows as empty; a root that cannot be read says why. */
async function readTree(link: Link, root: string, expanded: ReadonlySet<string>): Promise<Listings> {
  const read = foldersToList(expanded).map(async (folder) => {
    const entries = await listFolder(link, root, folder).catch((error: unknown) => {
      if (folder === '') throw error;
      return [];
    });
    return [folder, entries] as const;
  });
  return Object.fromEntries(await Promise.all(read));
}

interface Opened {
  readonly expanded: ReadonlySet<string>;
  readonly toggle: (rel: string, open: boolean) => void;
}

function useExpanded(): Opened {
  const [expanded, setExpanded] = useState<ReadonlySet<string>>(new Set());
  const toggle = (rel: string, open: boolean): void =>
    setExpanded((was) => {
      const next = new Set(was);
      if (open) next.add(rel);
      else next.delete(rel);
      return next;
    });
  return { expanded, toggle };
}

interface Cursor {
  readonly current: FileEntry | undefined;
  readonly select: (rel: string) => void;
}

function treeKeys(root: string, { current, select }: Cursor, { expanded, toggle }: Opened, copy: (text: string) => boolean): KeyBinding[] {
  const rel = current?.relativePath ?? '';
  const isFolder = current?.type === 'directory';
  const left = (): void => {
    if (isFolder && expanded.has(rel)) toggle(rel, false);
    else if (parentRelative(rel)) select(parentRelative(rel));
  };
  const right = (): void => {
    if (isFolder) toggle(rel, true);
  };
  const copyPath = (path: string): void => {
    if (rel) copy(path);
  };
  return [
    { key: 'right', run: right },
    { key: 'left', run: left },
    { key: 'y', label: 'copy path', run: () => copyPath(`${root}/${rel}`) },
    { key: 'shift+y', label: 'copy relative path', run: () => copyPath(rel) },
  ];
}

/** A change waits for a file of the item: the desktop renames and trashes no such item. */
const heldByDiff = (link: Link, path: string): boolean => Object.values(showsOf(link).get().diffs).some((diff) => diff.oldFilePath === path || diff.oldFilePath.startsWith(`${path}/`));

/** Asks the new name and gives it: false when it keeps its own. */
async function renamed(explorer: Explorer, one: FileEntry): Promise<boolean> {
  const name = await explorer.dialogs.prompt({ title: `Rename ${one.name}`, label: 'Name', verb: 'rename', initial: one.name });
  if (!name || name === one.name) return false;
  await renameTo(explorer, one.relativePath, name);
  return true;
}

interface EntryChanges {
  readonly rename: () => void;
  readonly trash: () => void;
}

/** Rename and Move to Trash of a row, as the desktop's menu of it has them. */
function useEntryChanges(root: string, reload: () => void): (entry: FileEntry | undefined) => EntryChanges {
  const { link, dialogs } = useShell();
  const preferences = useContext(PreferencesContext);
  const explorer = { link, dialogs, root, preferences };
  const change = (entry: FileEntry | undefined, run: (one: FileEntry) => Promise<boolean>) => (): void => {
    if (!entry) return;
    if (heldByDiff(link, `${root}/${entry.relativePath}`)) {
      dialogs.notice('Resolve or close the open diff for this item before changing it.', 'error');
      return;
    }
    run(entry).then(
      (changed) => {
        if (changed) reload();
      },
      (error: unknown) => dialogs.notice(messageOf(error), 'error'),
    );
  };
  return (entry) => ({ rename: change(entry, (one) => renamed(explorer, one)), trash: change(entry, (one) => trashEntries(explorer, [one])) });
}

function Tree({ root, sessionId, projectId, focused }: Readonly<{ root: string; sessionId: string; projectId: string; focused: boolean }>): ReactNode {
  const { navigation } = useShell();
  const copy = useCopy();
  const opened = useExpanded();
  const { expanded } = opened;
  const [selected, select] = useState<string | null>(null);
  const listing = useLoaded(`session-tree:${root}`, (link) => readTree(link, root, expanded));
  const { reload } = listing;
  // Files change under the tree while the user is elsewhere: read them again when the keyboard comes back.
  useEffect(() => {
    if (focused) reload();
  }, [expanded, focused, reload]);
  const rows = treeRows(listing.data ?? {}, expanded);
  const current = (rows.find((row) => row.entry.relativePath === selected) ?? rows[0])?.entry;
  const who = whoKeys(navigation, current?.type === 'file' ? `${root}/${current.relativePath}` : '');
  const changesOf = useEntryChanges(root, reload);
  const theme = useTheme();
  const open = ({ entry }: TreeRow): void => {
    if (entry.type === 'directory') opened.toggle(entry.relativePath, !expanded.has(entry.relativePath));
    else navigation.open('files.session-file', { sessionId, folder: root, focusOn: { filePath: `${root}/${entry.relativePath}`, panel: '1' } });
  };
  const menu = useRowMenu({ root, projectId, open, copy, changesOf });
  const changes = changesOf(current);
  useKeys(focused, [...treeKeys(root, { current, select }, opened, copy), { key: 'r', label: 'rename', run: changes.rename }, { key: 'delete', label: 'trash', run: changes.trash }, { key: '.', label: 'menu', run: () => menu(current) }, { key: 'shift+r', run: reload }, who]);
  const state = { expanded, marked: new Set<string>() };
  return (
    <box flexDirection="column" flexGrow={1} flexShrink={1} flexBasis={0} minHeight={1}>
      <text fg={theme.muted} flexShrink={0} wrapMode="none" truncate>
        {` ${basename(root)}`}
      </text>
      <State of={listing}>
        {() => <List items={rows} keyOf={(row) => row.entry.relativePath} row={(row) => treeRow(row, state)} selected={selected} onSelect={(row) => select(row.entry.relativePath)} onOpen={open} onMenu={({ entry }) => menu(entry)} focused={focused} empty="This project folder is empty" filterable />}
      </State>
    </box>
  );
}

export function SessionFiles({ target, focused }: ViewProps): ReactNode {
  const root = folderOf(target);
  if (!root) return <Message text="No project folder available" />;
  return <Tree key={root} root={root} sessionId={sessionOf(target)} projectId={projectOf(target)} focused={focused} />;
}
