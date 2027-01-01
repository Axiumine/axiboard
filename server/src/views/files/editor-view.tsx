// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A file of a project, or one outside them: its text to edit, a picture, or what it is when the terminal cannot show it.
import { useEffect, useState, type ReactNode } from 'react';
import { byteSize } from '@axiboard/shared/files-tree';
import type { ViewProps, ViewTarget } from '../../ui/contract';
import { useKeys, useLoaded, useMayLeave, useShell } from '../../ui/hooks';
import { Message, Picture, State } from '../../ui/kit';
import { openDocument, refKey, refName, refPath, type FileRef, type OpenedDocument } from './document';
import { Editor } from './editor';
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
      <Message text={reason} tone="warning" />
      <Message text={`Name: ${refName(file)}`} tone="muted" />
      <Message text={`Type: ${refused.type}`} />
      {refused.size === null ? null : <Message text={`Size: ${byteSize(refused.size)}`} />}
      <Message text={`Path: ${refPath(file)}`} />
    </box>
  );
}

function Refused({ file, refused, focused, reload }: Readonly<{ file: FileRef; refused: RefusedFile; focused: boolean; reload: () => void }>): ReactNode {
  const { navigation } = useShell();
  useKeys(focused, [{ key: 'escape', label: 'back', run: () => navigation.close() }]);
  // A picture written to again is drawn again; a text is the editor's to follow.
  useWatched(refPath(file), reload);
  const words = (reason: string): ReactNode => <Words file={file} refused={refused} reason={reason} />;
  if (refused.picture === undefined) return words(refused.reason);
  return (
    <Picture base64={refused.picture} name={refName(file)} fallback={words}>
      <Message text={`Path: ${refPath(file)}`} />
    </Picture>
  );
}

function Opened({ file, target, focused }: Readonly<{ file: FileRef; target: ViewTarget; focused: boolean }>): ReactNode {
  const create = target.focusOn?.create === '1';
  const opened = useLoaded(refKey(file), (link) => openDocument(link, file, { create }));
  const { navigation } = useShell();
  // A file that could not be read still closes by Escape, as its tab of the panel does.
  useKeys(focused && !opened.data && opened.error !== null, [{ key: 'escape', label: 'close', run: () => navigation.close() }]);
  return (
    <State of={opened}>
      {(document) => (document.kind === 'refused' ? <Refused file={file} refused={document} focused={focused} reload={opened.reload} /> : <Editor file={file} opened={document} focused={focused} about={target} line={Number(target.focusOn?.line) || 0} column={Number(target.focusOn?.['column']) || 0} />)}
    </State>
  );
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
  return <Opened key={refKey(file)} file={file} target={shown} focused={focused} />;
}
