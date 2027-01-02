// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// hg-actions-files.ts — the actions on files: an archive, a file of an old commit, and the commit.

import path from 'path';
import { safeRelativePath, toGitPath } from './git';
import { heardLines } from './heard-lines';
import { hgChoose, hgStatus } from './hg-status';
import { withPatterns } from './hg-repo';
import { textOf } from './hg-actions-args';
import { clearChoice, currentName, hg, mergeParent, nodeById, onFiles, statusOf, wdirNode } from './hg-actions-repo';
import type { HgAction, HgCtx } from './hg-actions-repo';
import { targetNode } from './hg-actions-target';

const MAX_COMMIT_MESSAGE_LENGTH = 100_000;

const createArchive: HgAction = async (ctx, params) => {
  const node = await targetNode(ctx, params);
  const { absPath, format } = params;
  if (typeof absPath !== 'string' || !absPath || !path.isAbsolute(absPath)) throw new Error('An absolute output path is required');
  if (format !== 'zip' && format !== 'tar') throw new Error(`Unsupported archive format '${String(format)}'`);
  // As git: no folder around the files and no file of Mercurial's own. hg reads % in the name as a format.
  const args = ['archive', '--config=ui.archivemeta=false', `--rev=${node}`, `--type=${format}`, '--prefix=.'];
  await hg(ctx, [...args, '--', absPath.replaceAll('%', '%%')]);
  return { absPath, format };
};

const resetFileToRevision: HgAction = async (ctx, params) => {
  const node = await nodeById(ctx, params.commit);
  const relative = toGitPath(safeRelativePath(ctx.dir, textOf(params.relPath)).relative);
  const listed = await hg(ctx, ['files', `--rev=${node}`, '--template={path}\\0', '--', `path:${relative}`], { raw: true, allowExitCodes: [1] });
  const files = listed.split('\0').filter(Boolean);
  // hg would delete a file the commit does not have; git refuses.
  if (!files.length) throw new Error(`pathspec '${relative}' did not match any file(s) known to hg`);
  await hg(ctx, ['revert', `--rev=${node}`, '--', `path:${relative}`]);
  // Git leaves it staged.
  hgChoose(ctx.dir, files, true);
  return { commit: params.commit, path: relative };
};

/** The chosen files, made ready for `hg commit`: new ones added, those deleted by hand removed. */
async function chosenFiles(ctx: HgCtx): Promise<string[]> {
  const staged = (await hgStatus(ctx.dir)).filter((change) => change.staged);
  const files = staged.flatMap((change) => (change.oldPath ? [change.path, change.oldPath] : [change.path]));
  const listed = new Set(files);
  const raw = (await statusOf(ctx, ['--unknown', '--deleted'])).filter((entry) => listed.has(entry.path));
  await onFiles(
    ctx,
    ['add'],
    raw.filter((entry) => entry.letter === '?').map((entry) => entry.path),
  );
  await onFiles(
    ctx,
    ['forget'],
    raw.filter((entry) => entry.letter === '!').map((entry) => entry.path),
  );
  return files;
}

function messageArg(value: unknown): string {
  if (typeof value !== 'string' || !value.trim()) throw new Error('A commit message is required');
  if (value.includes('\0')) throw new Error('The commit message must not contain a NUL byte');
  if (value.length > MAX_COMMIT_MESSAGE_LENGTH) throw new Error('The commit message is too long');
  return value;
}

/** `hg commit` of exactly these files; with none, only the message changes (an amend). Null: everything (a merge). */
async function commit(ctx: HgCtx, message: string, files: readonly string[] | null, amend: boolean): Promise<void> {
  const args = ['commit', '--logfile=-', ...(amend ? ['--amend'] : [])];
  // What the hooks print on stderr comes as progress.
  const run = (rest: string[]): Promise<string> => hg(ctx, [...args, ...rest], { input: message, onProgress: heardLines(ctx.onProgress), hooked: true });
  if (files === null) await run([]);
  else if (files.length) await withPatterns(files, (list) => run(['--', list]));
  else await run(['--exclude=glob:**']);
}

// `expectedBranch` is what the dialog showed: agents work in these folders too.
const commitStaged: HgAction = async (ctx, params) => {
  const message = messageArg(params.message);
  const { expectedBranch } = params;
  const now = await currentName(ctx);
  if (expectedBranch && now !== expectedBranch) {
    throw new Error(`Nothing was committed: the checked-out branch is now '${now}'. Check the branch above and commit again.`);
  }
  const amend = params.amend === true;
  // A merge is committed whole: Mercurial has no partial merge commit.
  const files = (await mergeParent(ctx)) ? null : await chosenFiles(ctx);
  if (files?.length === 0 && !amend) throw new Error('Nothing is staged to commit');
  await commit(ctx, message, files, amend);
  clearChoice(ctx);
  return { hash: await wdirNode(ctx), branch: await currentName(ctx) };
};

export const FILE_ACTIONS: Readonly<Record<string, HgAction>> = { createArchive, resetFileToRevision, commitStaged };
