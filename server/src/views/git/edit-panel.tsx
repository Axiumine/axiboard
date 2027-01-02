// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Editing a changed file from its diff, as the desktop's edit mode: what differs from the staged copy is marked as it is
// typed, ctrl+s saves and stays, and nobody's newer change is overwritten without asking.
import type { TextareaRenderable } from '@opentui/core';
import { editNote, type PorcelainChange } from '@axiboard/shared/git-change-actions';
import { editFile, editSave, type EditFile } from '@axiboard/shared/git-answers';
import type { Vcs } from '@axiboard/shared/vcs-id';
import { basename } from 'node:path';
import { useRef, useState, type ReactNode, type RefObject } from 'react';
import { useKeys, useLoaded, useShell, useTyping, useUnsaved } from '../../ui/hooks';
import { asRead, withLf } from '../../ui/line-endings';
import { plainText } from '../../ui/plain-text';
import { Message, State } from '../../ui/state';
import { measurable } from '../files/change-marks';
import { CodeArea, MarkNotes } from '../files/code-area';
import { FindBar } from '../files/find-bar';
import { useFind } from '../files/use-find';
import { useChangeMarks } from '../files/use-marks';
import { attempt } from './failure';

export interface EditPanelProps {
  readonly id: string;
  readonly folder: string;
  readonly change: PorcelainChange;
  readonly vcs: Vcs;
  readonly focused: boolean;
  /** The line to start at, from 1. */
  readonly line?: number | undefined;
  /** The file was written: the lists have something new to say. */
  readonly onSaved: () => void;
  /** The user left. */
  readonly onDone: (saved: boolean) => void;
}

interface Written {
  /** The text the file has, as the textarea gives it back. */
  readonly content: string;
  readonly version: string;
}

/** Writes the text, asking before it overwrites a file that changed since it was read. Answers the new version. */
function useWrite({ id, folder, change }: EditPanelProps) {
  const { link, dialogs } = useShell();
  const write = async (text: string, version: string | null): Promise<string | null> => {
    const extra: [string?] = version === null ? [] : [version];
    const saved = editSave(await link.request('save-project-git-edit-file', id, folder, change.path, text, ...extra));
    if (saved.ok) return saved.version;
    if (!saved.changed) throw new Error(saved.error);
    const overwrite = await dialogs.confirm({
      title: `“${plainText(basename(change.path))}” changed on disk`,
      text: 'It changed after you started editing it, perhaps by an agent. Saving puts your text in its place, and what changed on disk is lost.',
      yes: 'Overwrite',
      danger: true,
    });
    return overwrite ? await write(text, null) : null;
  };
  return write;
}

/** What is typed against what the file has: whether it differs, and saving it. */
function useEdits(area: RefObject<TextareaRenderable | null>, file: EditFile, props: EditPanelProps) {
  const { dialogs } = useShell();
  const written = useRef<Written>({ content: withLf(file.content), version: file.version });
  const [dirty, setDirty] = useState(false);
  const busy = useRef(false);
  const write = useWrite(props);
  useUnsaved(dirty ? `your edits of ${plainText(props.change.path)}` : null);
  const note = (): void => setDirty(area.current?.plainText !== written.current.content);
  const save = async (): Promise<void> => {
    const text = String(area.current?.plainText);
    if (busy.current || text === written.current.content) return;
    busy.current = true;
    await attempt(dialogs, 'Could not save', async () => {
      const version = await write(asRead(text, file.content), written.current.version);
      if (version === null) return;
      written.current = { content: text, version };
      note();
      dialogs.notice('Saved');
      props.onSaved();
    });
    busy.current = false;
  };
  return { dirty, note, save };
}

/** Back to the diff; what is not saved is dropped, once the user agrees. */
function useLeave(dirty: boolean, { change, onDone }: EditPanelProps): () => Promise<void> {
  const { dialogs } = useShell();
  return async () => {
    const asked = { title: `Discard your changes to “${plainText(basename(change.path))}”?`, text: 'They are not saved, and leaving edit mode drops them.', yes: 'Discard', danger: true };
    if (dirty && !(await dialogs.confirm(asked))) return;
    onDone(false);
  };
}

function Editor({ file, props }: Readonly<{ file: EditFile; props: EditPanelProps }>): ReactNode {
  const { focused, change, line = 0 } = props;
  const { keysFree } = useShell();
  const area = useRef<TextareaRenderable>(null);
  const edits = useEdits(area, file, props);
  const marks = useChangeMarks(area, measurable(withLf(file.base), file.content));
  const find = useFind(area);
  const [finding, setFinding] = useState(false);
  const leave = useLeave(edits.dirty, props);
  const live = focused && keysFree && !finding;
  useTyping(live);
  const textKeys = [
    { key: 'ctrl+f', label: 'find', run: () => setFinding(true) },
    { key: 'escape', label: 'close', run: () => void leave() },
  ];
  useKeys(focused, [{ key: 'ctrl+s', label: 'save', run: () => void edits.save() }, ...(finding ? [] : textKeys), ...marks.keys]);
  return (
    <box flexDirection="column" flexGrow={1} flexShrink={1} flexBasis={0} minHeight={1}>
      {edits.dirty ? <Message text="● Not saved" tone="warning" /> : null}
      {finding ? <FindBar find={find} focused={focused} close={() => setFinding(false)} /> : null}
      <CodeArea area={area} initial={withLf(file.content)} path={change.path} live={live} marks={marks} onChange={edits.note} line={line} />
      <MarkNotes marks={marks} />
    </box>
  );
}

export function EditPanel(props: EditPanelProps): ReactNode {
  const { id, folder, change, vcs, focused, onDone } = props;
  const loaded = useLoaded(`git-edit:${id}\n${folder}\n${change.path}`, async (link) => editFile(await link.request('read-project-git-edit-file', id, folder, change.path)));
  useKeys(focused && loaded.data === undefined, [{ key: 'escape', label: 'close', run: () => onDone(false) }]);
  return (
    <box flexDirection="column" flexGrow={1} flexShrink={1} flexBasis={0} minHeight={1}>
      <Message text={`${plainText(change.path)} · ${editNote(change, vcs)}`} />
      <State of={loaded}>{(file) => <Editor file={file} props={props} />}</State>
    </box>
  );
}
