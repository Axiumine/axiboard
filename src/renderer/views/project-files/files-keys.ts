// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The explorer's shortcuts on a focused row, or on the empty tree (no entry, and nothing to
// `activate`). The first binding that takes the press wins.
import { present } from '../../../common/present';
import { isMacPlatform } from '../files-common/keys';
import { projectEntryPath } from '../viewer/file-actions';
import { explorerClip, explorerManage, explorerPaste } from './files-actions';
import { env } from './files-env';
import { explorerMenuItems } from './files-menu';
import { openFileToSide } from './files-side';
import { focusElement, showMenu } from './files-tab-state';
import type { DirEntry } from './files-tab-state';
import type { ExplorerTarget } from './files-tree';

interface Press {
  event: KeyboardEvent;
  key: string;
  mac: boolean;
  mod: boolean;
  row: HTMLElement | null;
  activate: (() => unknown) | undefined;
}
/** A target with an entry: a row. */
type RowTarget = ExplorerTarget & { entry: DirEntry };
interface Binding<T extends ExplorerTarget> {
  takes(press: Press, target: T): boolean;
  run(press: Press, target: T): unknown;
}

/** The platform's modifier with `letter`, without Alt and Shift. */
const bare = ({ mod, key, event }: Press, letter: string): boolean => mod && !event.altKey && !event.shiftKey && key.toLowerCase() === letter;
/** The platform's modifier and Alt with a letter (Alt changes `key` on macOS, so the code counts too). */
const altChord = ({ mod, key, event }: Press, letter: string, code: string): boolean => mod && event.altKey && (key.toLowerCase() === letter || event.code === code);
const shiftAltF = ({ event }: Press): boolean => event.altKey && event.shiftKey && !event.metaKey && !event.ctrlKey && event.code === 'KeyF';
const plainEnter = ({ key, event }: Press): boolean => key === 'Enter' && !event.metaKey && !event.ctrlKey;
const activate = (press: Press): unknown => present(press.activate, 'row action')();

/** On a row and on the empty tree. */
const ANYWHERE: Binding<ExplorerTarget>[] = [
  {
    takes: (press, { entry }) => shiftAltF(press) && (!entry || entry.type === 'directory'),
    run: (_press, { project, root, entry }) => {
      env.openFilesSearch(project, { root, include: entry?.relativePath || '' });
    },
  },
  {
    takes: ({ key, event }) => key === 'ContextMenu' || (event.shiftKey && key === 'F10'),
    run: ({ row }, { project, root, entry }) => {
      showMenu(explorerMenuItems(project, root, entry), entry ? { anchor: row } : { x: 40, y: 120 });
    },
  },
  { takes: (press) => bare(press, 'v'), run: (_press, { project, root, entry }) => explorerPaste(project, root, entry) },
];

const ON_ROW: Binding<RowTarget>[] = [
  { takes: (press) => altChord(press, 'c', 'KeyC') && press.event.shiftKey && press.key.toLowerCase() === 'c', run: (_press, { entry }) => window.api.writeClipboard(entry.relativePath) },
  { takes: (press) => altChord(press, 'c', 'KeyC') && !press.event.shiftKey, run: (_press, { root, entry }) => window.api.writeClipboard(projectEntryPath(root, entry.relativePath)) },
  { takes: (press) => altChord(press, 'r', 'KeyR'), run: (_press, { project, root, entry }) => explorerManage(project, root, entry, 'reveal') },
  {
    takes: (press) => bare(press, 'c'),
    run: (_press, { project, root, entry }) => {
      explorerClip(project, root, entry, 'copy');
    },
  },
  {
    takes: (press) => bare(press, 'x'),
    run: (_press, { project, root, entry }) => {
      explorerClip(project, root, entry, 'cut');
    },
  },
  {
    takes: ({ mac, mod, key }) => (mod && key === 'Backspace') || (!mac && key === 'Delete'),
    run: (_press, { project, root, entry }) => explorerManage(project, root, entry, 'trash'),
  },
  {
    takes: ({ key, event }, { entry }) => event.ctrlKey && key === 'Enter' && entry.type === 'file',
    run: (_press, { project, root, entry }) => openFileToSide(project, root, entry.relativePath),
  },
  {
    takes: (press) => (press.mac && plainEnter(press)) || press.key === 'F2',
    run: (_press, { project, root, entry }) => explorerManage(project, root, entry, 'rename'),
  },
  {
    takes: ({ mac, key, event }) => key === ' ' || (!mac && key === 'Enter') || (event.metaKey && key === 'ArrowDown'),
    run: activate,
  },
  {
    takes: ({ key }) => key === 'ArrowDown' || key === 'ArrowUp',
    run: ({ key, row }) => {
      focusElement(key === 'ArrowDown' ? row?.nextElementSibling : row?.previousElementSibling);
    },
  },
  {
    takes: ({ key, row }, { entry }) => key === 'ArrowRight' && entry.type === 'directory' && row?.getAttribute('aria-expanded') === 'false',
    run: activate,
  },
  {
    takes: ({ key, row }, { entry }) => key === 'ArrowLeft' && entry.type === 'directory' && row?.getAttribute('aria-expanded') === 'true',
    run: activate,
  },
];

/** Run the first binding that takes the press, which then goes no further. */
function handle<T extends ExplorerTarget>(bindings: Binding<T>[], press: Press, target: T): boolean {
  const binding = bindings.find((candidate) => candidate.takes(press, target));
  if (!binding) return false;
  press.event.preventDefault();
  press.event.stopPropagation();
  binding.run(press, target);
  return true;
}

const hasEntry = (target: ExplorerTarget): target is RowTarget => !!target.entry;

export function onExplorerKey(event: KeyboardEvent, target: ExplorerTarget, row: HTMLElement | null, onActivate?: () => unknown): void {
  const mac = isMacPlatform();
  const press: Press = { event, key: event.key, mac, mod: mac ? event.metaKey : event.ctrlKey, row, activate: onActivate };
  if (handle(ANYWHERE, press, target)) return;
  if (hasEntry(target)) handle(ON_ROW, press, target);
}
