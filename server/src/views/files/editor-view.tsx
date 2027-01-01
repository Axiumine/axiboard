// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A file of a project, or one outside them: its text to edit, a picture, or what it is when the terminal cannot show it.
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { byteSize } from '@axiboard/shared/files-tree';
import type { ViewProps, ViewTarget } from '../../ui/contract';
import { useKeys, useLoaded, useMayLeave, useShell } from '../../ui/hooks';
import { Message, Picture, State } from '../../ui/kit';
import { plainText } from '../../ui/plain-text';
import { noteShown } from './compare';
import { refKey, refName, refPath, type FileRef, type OpenedDocument } from './document';
import { Editor, type InTab } from './editor';
import { loadFile } from './editor-open';
import { DocumentPreview } from './preview/document-view';
import { useWatched } from './use-watch';

export function fileOf(target: ViewTarget): FileRef | null {
  const { filePath, path, panel } = target.focusOn ?? {};
  if (filePath) return panel ? { filePath, anyPath: true } : { filePath };
  return target.folder && path ? { root: target.folder, path } : null;
}

type RefusedFile = Extract<OpenedDocument, { kind: 'refused' }>;

function Words({ file, refused, reason }: Readonly<{ file: FileRef; refused: RefusedFile; reason: string }>): ReactNode {
  return (
    <box flexDirection="column">
      <Message text={plainText(reason)} tone="warning" />
      <Message text={`Name: ${plainText(refName(file))}`} tone="muted" />
      <Message text={`Type: ${refused.type}`} />
      {refused.size === null ? null : <Message text={`Size: ${byteSize(refused.size)}`} />}
      <Message text={`Path: ${plainText(refPath(file))}`} />
    </box>
  );
}

function Refused({ file, refused, focused, reload }: Readonly<{ file: FileRef; refused: RefusedFile; focused: boolean; reload: () => void }>): ReactNode {
  const { navigation } = useShell();
  useKeys(focused, [{ key: 'escape', label: 'back', run: () => navigation.close() }]);
  // A picture written to again is drawn again; a text is the editor's to follow.
  useWatched(refPath(file), reload);
  const words = (reason: string): ReactNode => <Words file={file} refused={refused} reason={reason} />;
  if (refused.document) {
    return (
      <box flexDirection="column" flexGrow={1} flexShrink={1} flexBasis={0} minHeight={1}>
        <Message text={`Path: ${plainText(refPath(file))}`} />
        <DocumentPreview {...refused.document} focused={focused} fallback={words} />
      </box>
    );
  }
  if (refused.picture === undefined) return words(refused.reason);
  return (
    <Picture base64={refused.picture} name={refName(file)} fallback={words}>
      <Message text={`Path: ${plainText(refPath(file))}`} />
    </Picture>
  );
}

interface OpenedFileProps {
  readonly file: FileRef;
  readonly focused: boolean;
  /** What the editor was opened for: its session or its project. */
  readonly about: ViewTarget;
  /** Where to start, from 1; 0 for the top. */
  readonly line: number;
  readonly column: number;
  /** One to write that is not there yet. */
  readonly create: boolean;
  readonly tab?: InTab | undefined;
  /** The file is not there, and no text is kept for it. */
  readonly onGone?: (() => void) | undefined;
}

const GONE = 'The file is not there any more.';

/** The file as it is read: the editor of its text, or what it is when a terminal cannot show it. */
export function OpenedFile({ file, focused, about, line, column, create, tab, onGone }: OpenedFileProps): ReactNode {
  const opened = useLoaded(refKey(file), (link) => loadFile(link, file, { create }));
  const { link, navigation } = useShell();
  // "Open to the Side" puts another file beside the one shown last: a tab come back to is noted again.
  const key = refKey(file);
  const named = useRef(file);
  named.current = file;
  useEffect(() => {
    if (focused) noteShown(link, named.current);
  }, [link, key, focused]);
  // A file that could not be read still closes by Escape, as its tab of the panel does.
  useKeys(focused && !opened.data && opened.error !== null, [{ key: 'escape', label: 'close', run: () => navigation.close() }]);
  const gone = opened.error === GONE;
  // Called once, when the file is found gone: the latest one given.
  const latestGone = useRef(onGone);
  latestGone.current = onGone;
  useEffect(() => {
    if (gone) latestGone.current?.();
  }, [gone]);
  return <State of={opened}>{({ document, draft }) => (document.kind === 'refused' ? <Refused file={file} refused={document} focused={focused} reload={opened.reload} /> : <Editor file={file} opened={document} draft={draft} focused={focused} about={about} line={line} column={column} tab={tab} />)}</State>;
}

/** The file on screen. Another one opened in this same place takes it over once nothing would be lost. */
function useShown(target: ViewTarget): ViewTarget {
  const mayLeave = useMayLeave();
  const [shown, setShown] = useState(target);
  useEffect(() => {
    const next = fileOf(target);
    // Opened again with no file named, as by its tab: the one there stays.
    if (!next) return;
    const now = fileOf(shown);
    const show = (): void => setShown(target);
    if (now && refKey(now) === refKey(next)) show();
    else mayLeave(show);
  }, [target, shown, mayLeave]);
  return shown;
}

export function EditorView({ target, focused }: ViewProps): ReactNode {
  const shown = useShown(target);
  const file = fileOf(shown);
  if (!file) return <Message text="Choose a file in Files." />;
  const { line, column, create } = { ...shown.focusOn };
  return <OpenedFile key={refKey(file)} file={file} focused={focused} about={shown} line={Number(line) || 0} column={Number(column) || 0} create={create === '1'} />;
}
