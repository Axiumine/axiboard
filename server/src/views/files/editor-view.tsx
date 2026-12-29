// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A file of a project, or one outside them: its text to edit, or what it is when the terminal cannot show it.
import type { ReactNode } from 'react';
import { byteSize } from '@axiboard/shared/files-tree';
import type { ViewProps, ViewTarget } from '../../ui/contract';
import { useKeys, useLoaded, useShell } from '../../ui/hooks';
import { Message, State } from '../../ui/kit';
import { openDocument, refKey, refName, refPath, type FileRef, type OpenedDocument } from './document';
import { Editor } from './editor';
import { drafts } from './use-editor';

export function fileOf(target: ViewTarget): FileRef | null {
  const { filePath, path } = target.focusOn ?? {};
  if (filePath) return { filePath };
  return target.folder && path ? { root: target.folder, path } : null;
}

function Refused({ file, refused, focused }: Readonly<{ file: FileRef; refused: Extract<OpenedDocument, { kind: 'refused' }>; focused: boolean }>): ReactNode {
  const { navigation } = useShell();
  useKeys(focused, [{ key: 'escape', label: 'back', run: () => navigation.close() }]);
  return (
    <box flexDirection="column">
      <Message text={refused.reason} tone="warning" />
      <Message text={`Name: ${refName(file)}`} tone="muted" />
      <Message text={`Type: ${refused.type}`} />
      {refused.size === null ? null : <Message text={`Size: ${byteSize(refused.size)}`} />}
      <Message text={`Path: ${refPath(file)}`} />
    </box>
  );
}

function Opened({ file, target, focused }: Readonly<{ file: FileRef; target: ViewTarget; focused: boolean }>): ReactNode {
  const create = target.focusOn?.create === '1';
  const opened = useLoaded(refKey(file), async (link): Promise<OpenedDocument> => {
    const draft = drafts.get(refKey(file));
    if (!draft) return openDocument(link, file, { create });
    // Edits not saved open even when the file is gone or cannot be read any more: the save says what is wrong.
    const asWritten: OpenedDocument = { kind: 'text', content: draft.content, version: draft.version };
    return openDocument(link, file, { create: true }).then(
      (document) => (document.kind === 'text' ? document : asWritten),
      () => asWritten,
    );
  });
  return <State of={opened}>{(document) => (document.kind === 'refused' ? <Refused file={file} refused={document} focused={focused} /> : <Editor file={file} opened={document} focused={focused} line={Number(target.focusOn?.line) || 0} />)}</State>;
}

export function EditorView({ target, focused }: ViewProps): ReactNode {
  const file = fileOf(target);
  if (!file) return <Message text="Choose a file in Files." />;
  return <Opened key={refKey(file)} file={file} target={target} focused={focused} />;
}
