// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Editing a changed file from its diff: ctrl+s saves it, and nobody's newer change is overwritten without asking.
import type { TextareaRenderable } from '@opentui/core';
import { editNote, type PorcelainChange } from '@axiboard/shared/git-change-actions';
import { editFile, editSave, type EditFile } from '@axiboard/shared/git-answers';
import type { Vcs } from '@axiboard/shared/vcs-id';
import { useRef, useState, type ReactNode } from 'react';
import { useKeys, useLoaded, useShell, useTyping, useUnsaved } from '../../ui/hooks';
import { asRead, withLf } from '../../ui/line-endings';
import { Message, State } from '../../ui/state';
import { useTheme } from '../../ui/theme';
import { attempt } from './failure';

export interface EditPanelProps {
  readonly id: string;
  readonly folder: string;
  readonly change: PorcelainChange;
  readonly vcs: Vcs;
  readonly focused: boolean;
  /** `saved`: the file was written; else the user left. */
  readonly onDone: (saved: boolean) => void;
}

/** Saves the text, asking before it overwrites a file that changed since it was read. */
function useSave({ id, folder, change, onDone }: EditPanelProps) {
  const { link, dialogs } = useShell();
  const busy = useRef(false);
  const write = async (text: string, version: string | null): Promise<void> => {
    const extra: [string?] = version === null ? [] : [version];
    const saved = editSave(await link.request('save-project-git-edit-file', id, folder, change.path, text, ...extra));
    if (saved.ok) {
      dialogs.notice('Saved');
      onDone(true);
      return;
    }
    if (!saved.changed) throw new Error(saved.error);
    const overwrite = await dialogs.confirm({ title: 'The file changed', text: 'It changed on this computer since it was opened. Overwrite it with yours?', yes: 'Overwrite', danger: true });
    if (overwrite) await write(text, null);
  };
  return async (text: string, version: string): Promise<void> => {
    if (busy.current) return;
    busy.current = true;
    await attempt(dialogs, 'Could not save', () => write(text, version));
    busy.current = false;
  };
}

function Editor({ file, props }: Readonly<{ file: EditFile; props: EditPanelProps }>): ReactNode {
  const { focused, onDone } = props;
  const theme = useTheme();
  const { dialogs, keysFree } = useShell();
  const area = useRef<TextareaRenderable>(null);
  const [dirty, setDirty] = useState(false);
  const saved = useUnsaved(dirty ? `your edits of ${props.change.path}` : null);
  const save = useSave({
    ...props,
    onDone: (written) => {
      saved();
      onDone(written);
    },
  });
  const leave = async (): Promise<void> => {
    if (dirty && !(await dialogs.confirm({ title: 'Discard your edits?', text: 'What you wrote here is not saved.', yes: 'Discard', danger: true }))) return;
    onDone(false);
  };
  useTyping(focused && keysFree);
  useKeys(focused, [
    { key: 'ctrl+s', label: 'save', run: () => void save(asRead(String(area.current?.plainText), file.content), file.version) },
    { key: 'escape', label: 'close', run: () => void leave() },
  ]);
  return (
    <textarea ref={area} initialValue={withLf(file.content)} focused={focused && keysFree} flexGrow={1} textColor={theme.text} focusedTextColor={theme.text} backgroundColor={theme.background} focusedBackgroundColor={theme.background} onContentChange={() => setDirty(area.current?.plainText !== withLf(file.content))} />
  );
}

export function EditPanel(props: EditPanelProps): ReactNode {
  const { id, folder, change, vcs, focused, onDone } = props;
  const loaded = useLoaded(`git-edit:${id}\n${folder}\n${change.path}`, async (link) => editFile(await link.request('read-project-git-edit-file', id, folder, change.path)));
  useKeys(focused && loaded.data === undefined, [{ key: 'escape', label: 'close', run: () => onDone(false) }]);
  return (
    <box flexDirection="column" flexGrow={1} flexShrink={1} flexBasis={0} minHeight={1}>
      <Message text={`${change.path} · ${editNote(change, vcs)}`} />
      <State of={loaded}>{(file) => <Editor file={file} props={props} />}</State>
    </box>
  );
}
