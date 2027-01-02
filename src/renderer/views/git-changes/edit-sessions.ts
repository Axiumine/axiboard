// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The files in edit mode in this window, and what ends one: below both the editing (edit-mode.ts) and the store of the
// Changes (changes-store.ts), which drops a session whose file has no change left.
import { editorGlobal, eolChosen } from '../../editor/factories';
import { pageDeps } from './page-deps';
import type { GitEditSession } from './changes-model';
import type { EditorView } from '@codemirror/view';
import type { GitEditFileAnswer } from '../../../common/ipc/git-changes-answers';

interface Draft {
  content: string;
  base: string;
}
interface EditApi {
  platform?: string;
  readProjectGitEditFile(projectId: string, repoPath: string, path: string): Promise<GitEditFileAnswer | null | undefined>;
  saveProjectGitEditFile(projectId: string, repoPath: string, path: string, text: string, version: unknown, eolChosen?: true): Promise<GitEditFileAnswer | null | undefined>;
  setDraft?(filePath: string, draft: Draft): { ok?: boolean } | undefined;
  getDraft?(filePath: string): Draft | null | undefined;
  removeDraft?(filePath: string, change: unknown): unknown;
}
/** window.api as the edit mode reads it: what a page may lack is optional (the overload says so). */
export function api(): EditApi;
export function api(): object {
  return window.api;
}

/** Every file in edit mode in this window. */
export const gitEditSessions = new Set<GitEditSession>();

export function gitStopDraftTimer(session: GitEditSession): void {
  if (session.draftTimer) clearTimeout(session.draftTimer);
  session.draftTimer = null;
}

/** The text of a file in edit mode, with the file's line breaks (CRLF stays CRLF). */
export function gitEditText(view: EditorView): string {
  const get = editorGlobal('cmGetText');
  return get ? get(view) : view.state.doc.toString();
}

/** Whether a file in edit mode has text that is not saved, or a pick of its line ends that changes it all the same. */
export function gitEditDirty(session: GitEditSession): boolean {
  return gitEditText(session.view) !== session.saved || (Boolean(session.mixed) && !session.eolSaved && eolChosen(session.view));
}

export function shareViewerDraft(change: Parameters<typeof pageDeps.shareViewerDraft>[0]): void {
  pageDeps.shareViewerDraft(change);
}

export function gitDropEditDraft(session: GitEditSession): void {
  if (typeof session.kept !== 'string') return;
  session.kept = null;
  const change = { filePath: session.filePath, state: 'clean', content: session.saved };
  api().removeDraft?.(session.filePath, change);
  shareViewerDraft(change);
}

/** A file enters edit mode. */
export function gitAddEditSession(session: GitEditSession): void {
  gitEditSessions.add(session);
}

/** A file leaves edit mode: its editor goes. */
export function gitDropEditSession(session: GitEditSession): void {
  gitStopDraftTimer(session);
  gitEditSessions.delete(session);
  session.view.destroy();
  session.host.remove();
}
