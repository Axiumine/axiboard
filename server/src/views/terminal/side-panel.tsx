// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The panel beside a session's terminal, as the desktop's: the change Claude proposes, in the view of Changes to review,
// in the place of the files until it is answered; else the files it opened, a tab each. It has the keyboard only when
// the user gives it: by its command or a click.
import { basename } from 'node:path';
import { useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { closeFile, selectFile, sessionShows, useShows, type ShownFile } from '../../ui/agent-shows';
import { ShellContext, UnsavedContext, useKeys, useShell } from '../../ui/hooks';
import { Tabs } from '../../ui/tabs';
import { createUnsaved, leaving, unsavedOf, type Unsaved } from '../../ui/unsaved';
import { ChangesView } from '../alerts/changes-view';
import { EditorView } from '../files/editor-view';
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

interface FileTabProps {
  readonly sessionId: string;
  readonly file: ShownFile;
  readonly focused: boolean;
  readonly leave: () => void;
}

/**
 * One opened file. Closing it, by the editor's Escape, takes its tab away and gives the keyboard back to the terminal:
 * nothing is then typed into the file that comes in front.
 */
function FileTab({ sessionId, file, focused, leave }: Readonly<FileTabProps>): ReactNode {
  const shell = useShell();
  const own = useTabUnsaved();
  const reading = useReading(file.round ?? 0, own);
  const { filePath, line, column } = file;
  const target = useMemo(() => ({ sessionId, focusOn: placeFocus({ filePath, ...(line ? { line } : {}), ...(column ? { column } : {}) }) }), [sessionId, filePath, line, column]);
  const close = (): void =>
    leaving(own, shell.dialogs, () => {
      closeFile(shell.link, sessionId, filePath);
      leave();
    });
  return (
    <UnsavedContext.Provider value={own}>
      <ShellContext.Provider value={{ ...shell, navigation: { ...shell.navigation, close } }}>
        <EditorView key={reading} target={target} focused={focused} />
      </ShellContext.Provider>
    </UnsavedContext.Provider>
  );
}

/** Every tab stays drawn, so that what is typed in one is kept while another, or a change, is in front. */
function Files({ sessionId, focused, visible, leave }: Readonly<PanelProps & { visible: boolean }>): ReactNode {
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
          <FileTab sessionId={sessionId} file={file} focused={focused && file.filePath === front} leave={leave} />
        </box>
      ))}
    </box>
  );
}

export function SidePanel({ show, sessionId, focused, leave }: PanelProps & { readonly show: PanelContent }): ReactNode {
  const { link } = useShell();
  const hasFiles = sessionShows(useShows(link), sessionId).files.length > 0;
  const target = useMemo(() => ({ sessionId }), [sessionId]);
  return (
    <>
      {hasFiles ? <Files sessionId={sessionId} focused={focused && show === 'files'} visible={show === 'files'} leave={leave} /> : null}
      {show === 'changes' ? <ChangesView target={target} focused={focused} leave={leave} /> : null}
    </>
  );
}
