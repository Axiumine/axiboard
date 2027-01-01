// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The panel beside a session's terminal, as the desktop's: the change Claude proposes, to accept or reject, whole or
// change by change, in the place of the files until it is answered; else the files it opened, a tab each. It has the
// keyboard only when the user gives it: by its command or a click.
import type { PendingDiff } from '@axiboard/shared/ide-diffs';
import { basename } from 'node:path';
import { useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { closeFile, diffsOf, selectFile, sessionShows, useShows, type ShownFile } from '../../ui/agent-shows';
import { useSettled } from '../../ui/guards';
import { escapeIsHeld, ShellContext, UnsavedContext, useKeys, useShell } from '../../ui/hooks';
import { Tabs } from '../../ui/tabs';
import { createUnsaved, leaving, unsavedOf, type Unsaved } from '../../ui/unsaved';
import { ChangesView } from '../alerts/changes-view';
import { EditorView } from '../files/editor-view';
import { ChunkPicker } from './chunk-picker';
import { placeFocus } from './open-link';

/** What the panel has in front: the change that waits, or the files. */
export type PanelContent = 'changes' | 'files';

interface PanelProps {
  readonly sessionId: string;
  readonly focused: boolean;
  /** The keyboard goes back to the terminal. */
  readonly leave: () => void;
}

/** What one tab holds unsaved: closing it asks about that alone, and leaving the screen asks about it too. */
function useTabUnsaved(): Unsaved {
  const all = useContext(UnsavedContext);
  const [own] = useState(createUnsaved);
  useEffect(() => {
    const read = (): string | null => unsavedOf(own).join(', ') || null;
    all.holders.add(read);
    return () => {
      all.holders.delete(read);
    };
  }, [all, own]);
  return own;
}

/** Moves when the file was shown again and nothing typed in it would be lost: it is then read anew. */
function useReading(round: number, own: Unsaved): number {
  const [read, setRead] = useState({ round, key: 0 });
  if (read.round !== round) setRead({ round, key: unsavedOf(own).length ? read.key : read.key + 1 });
  return read.key;
}

/** One opened file. Closing it, by the editor's Escape, takes its tab away and goes nowhere. */
function FileTab({ sessionId, file, focused }: Readonly<{ sessionId: string; file: ShownFile; focused: boolean }>): ReactNode {
  const shell = useShell();
  const own = useTabUnsaved();
  const reading = useReading(file.round ?? 0, own);
  const { filePath, line, column } = file;
  const target = useMemo(() => ({ sessionId, focusOn: placeFocus({ filePath, ...(line ? { line } : {}), ...(column ? { column } : {}) }) }), [sessionId, filePath, line, column]);
  const close = (): void => leaving(own, shell.dialogs, () => closeFile(shell.link, sessionId, filePath));
  return (
    <UnsavedContext.Provider value={own}>
      <ShellContext.Provider value={{ ...shell, navigation: { ...shell.navigation, close } }}>
        <EditorView key={reading} target={target} focused={focused} />
      </ShellContext.Provider>
    </UnsavedContext.Provider>
  );
}

/** Every tab stays drawn, so that what is typed in one is kept while another, or a change, is in front. */
function Files({ sessionId, focused, visible }: Readonly<{ sessionId: string; focused: boolean; visible: boolean }>): ReactNode {
  const { link } = useShell();
  const { files, active } = sessionShows(useShows(link), sessionId);
  const paths = files.map((file) => file.filePath);
  // Opening and closing a file leave one of them in front.
  const front = String(active);
  const step = (by: number): void => selectFile(link, sessionId, String(paths.at((paths.indexOf(front) + by) % paths.length)));
  useKeys(focused && files.length > 1, [
    { key: 'ctrl+pageup', label: 'file', run: () => step(-1) },
    { key: 'ctrl+pagedown', label: 'file', run: () => step(1) },
  ]);
  return (
    <box visible={visible} flexDirection="column" flexGrow={1} flexShrink={1} flexBasis={0} minHeight={1}>
      <Tabs tabs={paths.map((filePath) => ({ id: filePath, title: basename(filePath) }))} active={front} onChange={(filePath) => selectFile(link, sessionId, filePath)} />
      {files.map((file) => (
        <box key={file.filePath} visible={file.filePath === front} flexDirection="column" flexGrow={1} flexShrink={1} flexBasis={0} minHeight={1}>
          <FileTab sessionId={sessionId} file={file} focused={focused && file.filePath === front} />
        </box>
      ))}
    </box>
  );
}

/** The change whose single changes are being chosen; with several that wait, it is asked which. */
function useChoosing(diffs: readonly PendingDiff[]) {
  const { dialogs } = useShell();
  const [chosen, setChosen] = useState<string | null>(null);
  const start = async (): Promise<void> => {
    const [first] = diffs;
    if (diffs.length === 1 && first) setChosen(first.diffId);
    else setChosen(await dialogs.pick({ title: 'Choose changes of which file?', choices: diffs.map((diff) => ({ id: diff.diffId, title: diff.oldFilePath, detail: diff.tabName })) }));
  };
  return { diff: diffs.find((diff) => diff.diffId === chosen), start, stop: () => setChosen(null) };
}

function Changes({ sessionId, focused, leave }: PanelProps): ReactNode {
  const { link } = useShell();
  const diffs = diffsOf(useShows(link), sessionId);
  // A change that just came, or slid under the keys as another was answered, takes no answer for a moment.
  const settled = useSettled(diffs.map((diff) => diff.diffId).join('\n'));
  const choosing = useChoosing(diffs);
  const target = useMemo(() => ({ sessionId }), [sessionId]);
  useKeys(focused && !choosing.diff, [
    {
      key: 'escape',
      label: 'terminal',
      // While the find of the diff is open, Escape is its own.
      run: () => {
        if (!escapeIsHeld()) leave();
      },
    },
    {
      key: 'c',
      label: 'choose changes',
      run: () => {
        if (settled) void choosing.start();
      },
    },
  ]);
  if (choosing.diff) return <ChunkPicker key={choosing.diff.diffId} diff={choosing.diff} focused={focused} close={choosing.stop} />;
  return <ChangesView target={target} focused={focused && settled} />;
}

export function SidePanel({ show, ...props }: PanelProps & { readonly show: PanelContent }): ReactNode {
  const { link } = useShell();
  const hasFiles = sessionShows(useShows(link), props.sessionId).files.length > 0;
  return (
    <>
      {hasFiles ? <Files sessionId={props.sessionId} focused={props.focused && show === 'files'} visible={show === 'files'} /> : null}
      {show === 'changes' ? <Changes {...props} /> : null}
    </>
  );
}
