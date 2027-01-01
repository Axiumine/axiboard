// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Everything that can be done in the editor, as one list: its keys, the menu (alt+m, or a right click) and the palette
// run the same commands.
import type { TextareaRenderable } from '@opentui/core';
import type { RefObject } from 'react';
import { useCopy } from '../../ui/clipboard';
import { useCommands } from '../../ui/command-registry';
import type { KeyBinding } from '../../ui/contract';
import { useKeys, useShell } from '../../ui/hooks';
import { keyLabel } from '../../ui/key-store';
import { edit, editorCommands, type EditorCommand } from './editor-commands';
import { selectedIn, withBox } from './editor-doc';
import { insert } from './editor-lines';
import type { Cursors } from './use-cursors';
import type { Editing } from './use-editor';
import type { Settings } from './use-editor-settings';
import type { VimEditing } from './use-vim';

interface ActionsOn {
  readonly area: RefObject<TextareaRenderable | null>;
  readonly focused: boolean;
  readonly editing: Editing;
  readonly settings: Settings;
  readonly cursors: Cursors;
  readonly vim: VimEditing;
  /** The find bar, or the comparison with the disk, has the keyboard. */
  readonly busy: boolean;
  readonly jumping: () => void;
  /** Those of the tabs. */
  readonly more: readonly EditorCommand[];
  /** The keys of the marks and of the agents. */
  readonly keys: readonly KeyBinding[];
  readonly find: () => void;
  readonly close: () => void;
}

/** Vim's own in normal and visual mode. */
const VIM_KEYS: ReadonlySet<string> = new Set(['ctrl+r', 'ctrl+d']);
/** The find bar's own while it is open (find-bar.tsx). */
const FIND_KEYS: ReadonlySet<string> = new Set(['alt+c', 'alt+w', 'alt+r', 'alt+p', 'alt+a']);

/** The desktop's Undo and Redo: a text area takes these keys by itself too (ui/text-keys.ts). */
function historyCommands(area: RefObject<TextareaRenderable | null>): EditorCommand[] {
  return [
    { id: 'undo', title: 'Undo', keys: ['ctrl+z'], run: () => withBox(area.current, (box) => box.undo()) },
    { id: 'redo', title: 'Redo', keys: ['ctrl+y', 'ctrl+shift+z'], run: () => withBox(area.current, (box) => box.redo()) },
  ];
}

function useClipboardCommands(area: RefObject<TextareaRenderable | null>): EditorCommand[] {
  const copy = useCopy();
  const take = (cut: boolean): void => {
    const selected = selectedIn(area.current);
    if (!selected) return;
    copy(selected);
    if (cut) edit(area.current, (doc) => insert(doc, ''));
  };
  return [
    { id: 'cut', title: 'Cut', run: () => take(true) },
    { id: 'copy', title: 'Copy', run: () => take(false) },
  ];
}

function useAll(on: ActionsOn): EditorCommand[] {
  const { dialogs } = useShell();
  const { editing } = on;
  const text = editorCommands({ area: () => on.area.current, dialogs, settings: on.settings, cursors: on.cursors, eol: editing.eol, setEol: editing.setEol, jumping: on.jumping });
  return [
    { id: 'save', title: 'Save', keys: ['ctrl+s'], run: () => void editing.save() },
    { id: 'reload', title: 'Reload from disk', keys: ['ctrl+l'], run: () => void editing.reload() },
    { id: 'find', title: 'Find and Replace', keys: ['ctrl+f'], run: on.find },
    ...historyCommands(on.area),
    ...useClipboardCommands(on.area),
    ...text,
    ...on.more,
  ];
}

const detailOf = (command: EditorCommand): string => (command.keys ?? []).map(keyLabel).join(' ');

/** Whether Escape leaves the editor: nothing nearer takes it. */
const canLeave = ({ busy, cursors, vim }: ActionsOn): boolean => !busy && !cursors.count && (vim.mode === null || (vim.mode === 'normal' && !vim.waiting));

const LABELS: Readonly<Record<string, string>> = { save: 'save', find: 'find', reload: 'reload' };

/** What still works while the find bar, a preview or the comparison stands over the text. */
function atHand({ busy, editing, more }: ActionsOn, command: EditorCommand): boolean {
  if (!busy || command.id === 'save' || command.id === 'reload') return true;
  // The comparison has a find of its own.
  if (command.id === 'find') return !editing.disk.comparing && !editing.kept.comparing;
  return more.includes(command);
}

function bindingsOf(on: ActionsOn, commands: readonly EditorCommand[]): KeyBinding[] {
  const vimBusy = on.vim.mode !== null && on.vim.mode !== 'insert';
  const taken = (key: string): boolean => (vimBusy && VIM_KEYS.has(key)) || (on.busy && FIND_KEYS.has(key));
  return commands
    .filter((command) => atHand(on, command))
    .flatMap(({ id, keys = [], run }) => keys.map((key) => ({ key, run, ...(LABELS[id] === undefined ? {} : { label: LABELS[id] }) })))
    .filter(({ key }) => !taken(key));
}

/** Gives the keys and the palette their commands; answers what opens the menu. */
export function useEditorActions(on: ActionsOn): () => void {
  const { dialogs } = useShell();
  const commands = useAll(on);
  const menu = async (): Promise<void> => {
    const picked = await dialogs.pick({ title: 'Editor', choices: commands.map((one) => ({ id: one.id, title: one.title, detail: detailOf(one) })) });
    commands.find((one) => one.id === picked)?.run();
  };
  const open = (): void => void menu();
  const escape: KeyBinding[] = canLeave(on) ? [{ key: 'escape', label: 'close', run: on.close }] : [];
  useKeys(on.focused, [...bindingsOf(on, commands), ...on.keys, { key: 'alt+m', label: 'menu', run: open }, ...escape]);
  // "New Untitled File" is in the palette from anywhere already (editor-front.tsx).
  const offered = on.focused ? commands.filter(({ id }) => id !== 'new-untitled') : [];
  useCommands(offered.map(({ id, title, run }) => ({ id: `editor-${id}`, label: title, group: 'Editor', run })));
  return open;
}
