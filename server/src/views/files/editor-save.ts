// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The save of the editor: a file somebody else changed is written over only after the user says so.
import type { Link } from '../../link/link';
import type { Dialogs } from '../../ui/contract';
import { messageOf } from '../../ui/hooks';
import { createDocument, EMPTY_VERSION, remakeDocument, saveDocument, type FileRef } from './document';

export interface Draft {
  readonly content: string;
  /** The version the text was read at. */
  readonly version: string;
  readonly missing: boolean;
  /** The user picked the kind of line end it has. */
  readonly eolChosen?: boolean;
}

export type SaveOutcome = { readonly kind: 'saved'; readonly version: string } | { readonly kind: 'reload' } | { readonly kind: 'kept' };

/** What the user wants done with a file that changed under the editor. */
function askAboutChange(dialogs: Dialogs): Promise<string | null> {
  return dialogs.pick({
    title: 'The file changed on the computer',
    choices: [
      { id: 'keep', title: 'Keep editing' },
      { id: 'reload', title: 'Reload it', detail: 'Your edits are lost' },
      { id: 'overwrite', title: 'Overwrite it', detail: 'With your text' },
    ],
  });
}

/** Whether the file of a project is not there any more. */
async function isGone(link: Link, file: FileRef): Promise<boolean> {
  if ('filePath' in file) return false;
  return link.request('read-project-file', file.root, file.path).then(
    (read) => !read.ok && read.code === 'ENOENT',
    () => false,
  );
}

const MAKE_AGAIN = { title: 'The file is not there any more', text: 'Create it again with your text?', yes: 'Create', danger: true };

/** Writes the text, and asks which stays for as long as the file has another one. */
async function writeDraft({ link, dialogs }: { link: Link; dialogs: Dialogs }, file: FileRef, draft: Draft): Promise<SaveOutcome> {
  if (draft.missing) await createDocument(link, file);
  let { version } = draft;
  // A file outside the projects that is gone is made again.
  let remade = draft.missing && 'filePath' in file ? file.filePath : null;
  for (;;) {
    const saved = remade === null ? await saveDocument(link, file, { content: draft.content, version, eolChosen: draft.eolChosen }) : await remakeDocument(link, remade, draft.content);
    if ('version' in saved) return { kind: 'saved', version: saved.version };
    const choice = await askAboutChange(dialogs);
    if (choice === 'reload') return { kind: 'reload' };
    if (choice !== 'overwrite') return { kind: 'kept' };
    // It is there: written over the version it has now.
    version = saved.changed;
    remade = null;
  }
}

export async function saveDraft(host: { link: Link; dialogs: Dialogs }, file: FileRef, draft: Draft): Promise<SaveOutcome> {
  const { link, dialogs } = host;
  try {
    return await writeDraft(host, file, draft);
  } catch (error) {
    if (!draft.missing && (await isGone(link, file)) && (await dialogs.confirm(MAKE_AGAIN))) return saveDraft(host, file, { ...draft, missing: true, version: EMPTY_VERSION });
    dialogs.notice(messageOf(error), 'error');
    return { kind: 'kept' };
  }
}
