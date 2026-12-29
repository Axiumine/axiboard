// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The save of the editor: a file somebody else changed is written over only after the user says so.
import type { Link } from '../../link/link';
import type { Dialogs } from '../../ui/contract';
import { messageOf } from '../../ui/hooks';
import { createDocument, EMPTY_VERSION, saveDocument, type FileRef } from './document';

export interface Draft {
  readonly content: string;
  /** The version the text was read at. */
  readonly version: string;
  readonly missing: boolean;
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

export async function saveDraft(host: { link: Link; dialogs: Dialogs }, file: FileRef, draft: Draft): Promise<SaveOutcome> {
  const { link, dialogs } = host;
  try {
    if (draft.missing) await createDocument(link, file);
    let { version } = draft;
    for (;;) {
      const saved = await saveDocument(link, file, draft.content, version);
      if ('version' in saved) return { kind: 'saved', version: saved.version };
      const choice = await askAboutChange(dialogs);
      if (choice === 'reload') return { kind: 'reload' };
      if (choice !== 'overwrite') return { kind: 'kept' };
      version = saved.changed;
    }
  } catch (error) {
    if (!draft.missing && (await isGone(link, file)) && (await dialogs.confirm(MAKE_AGAIN))) return saveDraft(host, file, { ...draft, missing: true, version: EMPTY_VERSION });
    dialogs.notice(messageOf(error), 'error');
    return { kind: 'kept' };
  }
}
