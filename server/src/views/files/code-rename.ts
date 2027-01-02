// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Rename Symbol: the new name, then the files the rename changes, and only with a yes are they written, as that list says
// (rename-code-symbol). The engine refuses it when a file changed meanwhile. It is made on the saved files: one with
// changes not saved, here or in another window, stops it, as the rename would be written under them.
import { shortFile } from '@axiboard/shared/lsp-places';
import type { CodeRenameAnswer, CodeRenameAt } from '@axiboard/shared/remote/dto-code';
import { positionAt } from '@axiboard/shared/text-edits';
import type { Link } from '../../link/link';
import type { Dialogs } from '../../ui/contract';
import { withLf } from '../../ui/line-endings';
import { plainText } from '../../ui/plain-text';
import type { LspClient } from './code-client';
import { openDocument } from './document';
import { listDrafts } from './editor-drafts';
import { wordAt } from './editor-lines';

interface Renaming {
  readonly link: Link;
  readonly dialogs: Dialogs;
  /** The folder of the project the file is in, and the file's path in it. */
  readonly root: string;
  readonly relativePath: string;
  readonly client: LspClient;
  readonly cursor: number;
  /** The editor's text as it is now. */
  readonly text: () => string;
  readonly save: () => Promise<unknown>;
}

const LISTED = 8;

/** The version of the file on disk, when the text here is what it holds; else null. */
async function savedVersion({ link, root, relativePath, text }: Renaming): Promise<string | null> {
  const disk = await openDocument(link, { root, path: relativePath });
  return disk.kind === 'text' && withLf(disk.content) === text() ? disk.version : null;
}

/** The version to rename from, asking to save first when the text is not on disk. */
async function versionToRename(renaming: Renaming): Promise<string | null> {
  const version = await savedVersion(renaming);
  if (version !== null) return version;
  const { dialogs, save } = renaming;
  if (!(await dialogs.confirm({ title: 'Save the file and rename?', text: 'The rename is made on the saved files.', yes: 'Save' }))) return null;
  await save();
  const saved = await savedVersion(renaming);
  if (saved === null) dialogs.notice('Not renamed: the file is not saved', 'error');
  return saved;
}

const changesOf = (edits: number): string => (edits === 1 ? '1 change' : `${edits} changes`);

/** The list the yes is for. */
function question(name: string, files: NonNullable<CodeRenameAnswer['files']>): { title: string; text: string } {
  const shown = files.slice(0, LISTED).map(({ relativePath, edits }) => `• ${plainText(relativePath)} (${changesOf(edits)})`);
  if (files.length > LISTED) shown.push(`+ ${files.length - LISTED} more`);
  const count = files.length === 1 ? '1 file' : `${files.length} files`;
  return { title: `Rename to "${name}" in ${count}?`, text: `${shown.join('\n')}\n\nThe files are changed on disk.` };
}

const failed = ({ dialogs }: Renaming, answer: CodeRenameAnswer): void => dialogs.notice(`Rename failed: ${answer.error ?? 'nothing was changed'}`, 'error');

/** Whether another file of the list has changes not saved; says which. */
async function blocked({ link, dialogs, root, relativePath }: Renaming, files: NonNullable<CodeRenameAnswer['files']>): Promise<boolean> {
  const drafts = new Set((await listDrafts(link)).map(({ filePath }) => filePath));
  const own = `${root}/${relativePath}`;
  const held = files.map((file) => `${file.root}/${file.relativePath}`).filter((path) => path !== own && drafts.has(path));
  if (held.length) dialogs.notice(`Not renamed: save or discard the changes of ${held.map((path) => shortFile(own, path)).join(', ')} first`, 'error');
  return held.length > 0;
}

async function renameTo(renaming: Renaming, at: CodeRenameAt): Promise<void> {
  const { link, dialogs, root, relativePath } = renaming;
  const planned = await link.request('rename-code-symbol', root, relativePath, at);
  const { token, files } = planned;
  if (!planned.ok || !token || !files) {
    failed(renaming, planned);
    return;
  }
  if (await blocked(renaming, files)) return;
  if (!(await dialogs.confirm({ ...question(at.name, files), yes: 'Change Them', danger: true }))) return;
  // Asked again: another window may have been written in while the question stood.
  if (await blocked(renaming, files)) return;
  const made = await link.request('rename-code-symbol', root, relativePath, { ...at, token });
  if (made.ok && made.applied) dialogs.notice('Renamed');
  else failed(renaming, made);
}

/** The name at the cursor, or null after saying why there is none to rename. */
function nameToRename({ dialogs, client, cursor }: Renaming, now: string): string | null {
  const able = Boolean(client.capabilities()['renameProvider']);
  const range = wordAt(now, cursor);
  if (able && range) return now.slice(range.from, range.to);
  dialogs.notice(able ? 'No name under the cursor' : 'This language server cannot rename');
  return null;
}

export async function renameSymbol(renaming: Renaming): Promise<void> {
  const { dialogs, cursor, text } = renaming;
  const now = text();
  const word = nameToRename(renaming, now);
  if (word === null) return;
  const name = (await dialogs.prompt({ title: 'Rename Symbol', label: 'New name', verb: 'rename', initial: word }))?.trim();
  if (!name || name === word) return;
  const version = await versionToRename(renaming);
  if (version === null) return;
  // The place was taken from the text as it was: one read again meanwhile may have another name there.
  if (text() !== now) {
    dialogs.notice('Not renamed: the text changed meanwhile', 'error');
    return;
  }
  await renameTo(renaming, { ...positionAt(now, cursor), name, version });
}
