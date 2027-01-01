// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The commands of the Opened files list: its keys, and the menu of a row with the desktop's words.
import { useContext } from 'react';
import type { KeyBinding, Navigation } from '../../ui/contract';
import { attempt } from '../../ui/attempt';
import { escapeIsHeld, messageOf, useShell } from '../../ui/hooks';
import { plainText } from '../../ui/plain-text';
import { PreferencesContext } from '../../ui/preferences';
import { whoKeys } from '../agents/file-agents';
import { closeListed, moveFile, moveProject, offerRemoveMissing, pinFile, pinProject, removeListed, isFileRow, type FileRow, type ListedHost, type Move } from './listed-actions';
import { unopenable, type ListedData, type ListedRow } from './listed-data';
import { openAskedPath } from './open-path';

interface ListedState {
  readonly data: ListedData;
  readonly rows: readonly ListedRow[];
  readonly ticks: ReadonlySet<string>;
  readonly setTicks: (ticks: ReadonlySet<string>) => void;
  readonly reload: () => void;
  readonly select: (key: string) => void;
  readonly refilter: () => void;
}

interface Item {
  readonly id: string;
  readonly title: string;
  readonly disabled?: boolean;
  readonly run: () => unknown;
}

interface Commands {
  readonly ticked: () => FileRow[];
  readonly open: (row: FileRow) => void;
  readonly openTicked: () => void;
  readonly pin: (row: ListedRow) => void;
  readonly move: (row: ListedRow, step: number) => void;
  readonly remove: (row: ListedRow) => void;
  readonly tick: (row: ListedRow) => void;
  readonly clear: () => void;
  readonly add: () => void;
  readonly menu: (row: ListedRow) => Promise<void>;
  readonly refilter: () => void;
  readonly reload: () => void;
  readonly who: (row: ListedRow | undefined) => KeyBinding;
}

/** The move of a row, whether it is a file or a project's heading. */
function moveOf({ data, rows }: ListedState, link: Parameters<typeof moveFile>[0], { row, step }: { row: ListedRow; step: number }): Move {
  return isFileRow(row) ? moveFile(link, data, { rows, row, step }) : moveProject(link, data, { rows, heading: row, step });
}

/** Says what the computer refused, and reads the lists again once it took the change. */
function useChange(state: ListedState): (run: Promise<unknown>) => void {
  const { dialogs } = useShell();
  return (run) => void run.then(state.reload, (error: unknown) => dialogs.notice(messageOf(error), 'error'));
}

function useHost(): ListedHost {
  const { link, dialogs } = useShell();
  const preferences = useContext(PreferencesContext);
  return { link, dialogs, preferences };
}

function useChanges(state: ListedState): Pick<Commands, 'pin' | 'move' | 'remove'> {
  const host = useHost();
  const { link } = host;
  const change = useChange(state);
  return {
    pin: (row) => {
      if (isFileRow(row)) change(pinFile(link, row));
      else if (row.pin) change(pinProject(link, row.pin));
    },
    move: (row, step) => {
      const move = moveOf(state, link, { row, step });
      if (!move) return;
      // The cursor goes with what it moves.
      state.select(row.key);
      change(move());
    },
    remove: (row) => {
      if (!isFileRow(row)) return;
      if (row.listed) change(closeListed(host, row));
      else if (row.opened) change(removeListed(host, row));
    },
  };
}

/** Each in a tab, the first one in front: one place for all of them. */
function showAll(navigation: Pick<Navigation, 'open'>, rows: readonly FileRow[]): void {
  const [first] = rows;
  if (!first) return;
  const also: Record<string, string> = rows.length > 1 ? { also: JSON.stringify(rows.map((row) => row.file.filePath)) } : {};
  // One outside the lists is read as any file of the computer, and so are those opened with it.
  const panel: Record<string, string> = rows.some((row) => row.elsewhere) ? { panel: '1' } : {};
  navigation.open('files.listed-editor', { focusOn: { filePath: first.file.filePath, ...panel, ...also } });
}

function useOpening(state: ListedState): Pick<Commands, 'ticked' | 'open' | 'openTicked' | 'add'> {
  const host = useHost();
  const { link, dialogs } = host;
  const { navigation } = useShell();
  const change = useChange(state);
  /** Whether it can be opened; why not is said. */
  const openable = ({ file }: FileRow): boolean => {
    const why = unopenable(file);
    if (why === null) return true;
    dialogs.notice(plainText(why), 'error');
    return false;
  };
  const open = (row: FileRow): void => {
    const gone = row.file.exists === false && !row.file.unreachable;
    if (gone && (row.opened || row.pinned)) change(offerRemoveMissing(host, row));
    else if (openable(row)) showAll(navigation, [row]);
  };
  const ticked = (): FileRow[] => state.rows.filter(isFileRow).filter((row) => state.ticks.has(row.key));
  const openTicked = (): void => {
    // A file in two sections is opened once.
    const chosen = [...new Map(ticked().map((row) => [row.file.filePath, row])).values()];
    state.setTicks(new Set());
    showAll(navigation, chosen.filter(openable));
  };
  const add = async (): Promise<void> => {
    if (await openAskedPath({ link, dialogs, navigation })) state.reload();
  };
  return { ticked, open, openTicked, add: () => void add() };
}

/** "Close" for one the desktop has it for, else "Remove from list" for one opened. */
function removeItems(commands: Commands, row: FileRow): Item[] {
  const run = (): void => commands.remove(row);
  if (row.listed) return [{ id: 'close', title: 'Close', run }];
  return row.opened ? [{ id: 'remove', title: 'Remove from list', run }] : [];
}

function fileItems(commands: Commands, row: FileRow, who: () => void): Item[] {
  const { file, pinned } = row;
  const gone = file.exists === false && !file.unreachable;
  const moves: Item[] = pinned
    ? [
        { id: 'up', title: 'Move up', run: () => commands.move(row, -1) },
        { id: 'down', title: 'Move down', run: () => commands.move(row, 1) },
      ]
    : [];
  return [{ id: 'open', title: 'Open here', run: () => commands.open(row), ...(gone ? { disabled: true } : {}) }, { id: 'pin', title: pinned ? 'Unpin' : 'Pin to the top', run: () => commands.pin(row) }, ...moves, { id: 'who', title: 'Who changed it', run: who }, ...removeItems(commands, row)];
}

function headingItems(commands: Commands, row: Extract<ListedRow, { title: string }>): Item[] {
  const { pin } = row;
  if (!pin) return [];
  const moves: Item[] = pin.pinned
    ? [
        { id: 'up', title: 'Move up', run: () => commands.move(row, -1) },
        { id: 'down', title: 'Move down', run: () => commands.move(row, 1) },
      ]
    : [];
  return [{ id: 'pin', title: pin.pinned ? 'Unpin project' : 'Pin project to the top', run: () => commands.pin(row) }, ...moves];
}

/** The menu of a row, or of the ticked files where some are. */
function itemsOf(commands: Commands, row: ListedRow): Item[] {
  const count = commands.ticked().length;
  if (count) {
    return [
      { id: 'open-all', title: `Open ${count} files here`, run: commands.openTicked },
      { id: 'clear', title: 'Clear selection', run: commands.clear },
    ];
  }
  return isFileRow(row) ? fileItems(commands, row, commands.who(row).run) : headingItems(commands, row);
}

export function useListedCommands(state: ListedState): Commands {
  const { dialogs, navigation } = useShell();
  const commands: Commands = {
    ...useChanges(state),
    ...useOpening(state),
    tick: (row) => {
      if (!isFileRow(row)) return;
      const next = new Set(state.ticks);
      if (!next.delete(row.key)) next.add(row.key);
      state.setTicks(next);
    },
    clear: () => state.setTicks(new Set()),
    refilter: state.refilter,
    reload: state.reload,
    who: (row) => whoKeys(navigation, row && isFileRow(row) ? row.file.filePath : ''),
    menu: async (row) => {
      const items = itemsOf(commands, row);
      if (!items.length) return;
      const picked = await dialogs.pick({ title: plainText(isFileRow(row) ? row.file.filePath : row.title), choices: items });
      const chosen = items.find((one) => one.id === picked);
      await attempt(dialogs, () => Promise.resolve(chosen?.run()));
    },
  };
  return commands;
}

/** Enter on a row, or on any where files are ticked. */
export function openRows(commands: Commands, row: ListedRow): void {
  if (commands.ticked().length) commands.openTicked();
  else if (isFileRow(row)) commands.open(row);
}

export function listedKeys(commands: Commands, current: ListedRow | undefined): KeyBinding[] {
  const on = (run: (row: ListedRow) => void) => (): void => [current].filter((row) => row !== undefined).forEach(run);
  const keys: KeyBinding[] = [
    { key: 'f', label: 'filter', run: commands.refilter },
    { key: 'space', label: 'tick', run: on(commands.tick) },
    { key: 'p', label: 'pin', run: on(commands.pin) },
    { key: 'shift+up', label: 'move up', run: on((row) => commands.move(row, -1)) },
    { key: 'shift+down', label: 'move down', run: on((row) => commands.move(row, 1)) },
    { key: 'a', label: 'open a path', run: commands.add },
    { key: 'delete', label: 'remove from list', run: on(commands.remove) },
    { key: '.', label: 'menu', run: on((row) => void commands.menu(row)) },
    { key: 'shift+r', run: commands.reload },
    commands.who(current),
  ];
  // The Escape that closes a filter leaves the ticks.
  if (commands.ticked().length)
    keys.push({
      key: 'escape',
      label: 'clear',
      run: () => {
        if (!escapeIsHeld()) commands.clear();
      },
    });
  return keys;
}
