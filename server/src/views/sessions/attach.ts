// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A file for a session from its menu: saved with the session's attachments, and its path pasted in the CLI's prompt, as the
// phone app does with what it attaches. The chat keeps its files with the message instead (chat-files.ts).
import { attachmentName, MAX_ATTACHMENT_BYTES, pasteText, TOO_LARGE } from '@axiboard/shared/attachment-paste';
import { readFile, stat } from 'node:fs/promises';
import { basename } from 'node:path';
import type { Dialogs } from '../../ui/contract';
import { act } from '../../ui/act';
import type { Link } from '../../link/link';
import { typeInto } from '../../ui/session-input';
import { attempt } from '../attempt';

export async function attachFile(link: Link, dialogs: Dialogs, sessionId: string): Promise<void> {
  const path = (await dialogs.prompt({ title: 'Attach a file', verb: 'attach', label: 'The path of a file on this computer' }))?.trim();
  if (!path) return;
  await attempt(dialogs, async () => {
    const { size } = await stat(path);
    if (size > MAX_ATTACHMENT_BYTES) throw new Error(TOO_LARGE);
    if (!size) throw new Error('The file is empty');
    const data = (await readFile(path)).toString('base64');
    const saved = await act(link, 'save-session-attachment', sessionId, attachmentName(basename(path)), data);
    if (!saved.path) throw new Error('The computer did not save the file');
    const pasted = pasteText([saved.path]);
    if (await typeInto({ link, dialogs }, { current: sessionId }, (write) => write(pasted))) dialogs.notice(`Attached ${basename(path)}: its path is in the prompt`);
  });
}
