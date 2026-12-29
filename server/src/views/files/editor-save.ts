// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The save of the editor: a file somebody else changed is written over only after the user says so.
import type { Link } from '../../link/link';
import type { Dialogs } from '../../ui/contract';
import { messageOf } from '../../ui/hooks';
import { createDocument, saveDocument, type FileRef } from './document';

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
    dialogs.notice(messageOf(error), 'error');
    return { kind: 'kept' };
  }
}
