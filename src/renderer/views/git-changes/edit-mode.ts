// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Changes tab's edit mode (project-git-view.js "Edit mode"): edit turns the
// diff into an editor of the file on disk, with what differs from the staged
// copy marked as it is typed. Save writes the file and stays in edit mode: the
// edit becomes a change to stage in the list. Exit Edit Mode goes back to the
// diff, after asking when something is not saved. A file stays in edit mode
// while another file is looked at, and its rows show a pencil. Unsaved text is
// kept in the file's draft (file-drafts.js), as in every editor
// (viewer-panel.js): entering edit mode again after a restart brings it back.
//
// The editor itself is the legacy CodeMirror merge viewer: it is never
// re-created here, the legacy createUnifiedMergeViewer is called when needed.
// The tab draws through the store (the React view), so a change of the edit
// state is a change to the shared tab state followed by store.emit().
import { editor, editorGlobal } from '../../editor/factories';
import { pageDeps } from './page-deps';
import { gitDiffKey, gitEditKey, pathBasename } from './changes-model';
import type { EditSession, GitRepo, GitTabState, Item } from './changes-model';
import { prepareChanges, refreshRepositories, requestDiff, tabState } from './changes-store';
import type { GitTabStore } from './changes-store';
import { alertOnTarget } from '../../ui/overlay-target';

export const GIT_DRAFT_DELAY_MS = 300;

/** A file in edit mode: its editor and what is known of the file on disk. */
export interface GitEditSession extends EditSession {
  host: HTMLElement;
  view: EditorView;
  version: unknown;
  saved: string;
  busy: boolean;
  filePath: string;
  kept: string | null;
  draftTimer: ReturnType<typeof setTimeout> | null;
}

/** The part of the legacy CodeMirror view the edit mode uses. */
interface EditorView {
  state: { doc: { toString(): string } };
  destroy(): void;
  focus(): void;
  requestMeasure(): void;
}

interface EditFile { ok?: boolean; error?: string; code?: string; version?: unknown; base?: string; content?: string }
interface Draft { content: string; base: string }
interface EditApi {
  platform?: string;
  readProjectGitEditFile(projectId: string, repoPath: string, path: string): Promise<EditFile>;
  saveProjectGitEditFile(projectId: string, repoPath: string, path: string, text: string, version: unknown): Promise<EditFile>;
  setDraft?(filePath: string, draft: Draft): { ok?: boolean } | undefined;
  getDraft?(filePath: string): Draft | null | undefined;
  removeDraft?(filePath: string, change: unknown): unknown;
}
const api = (): EditApi => window.api as unknown as EditApi;

/** Every file in edit mode in this window. */
export const gitEditSessions = new Set<GitEditSession>();
// The window the listeners are on (one per window: a page has one).
let boundWindow: Window | null = null;

/** The path on disk of a repository's file, as the other editors name it. */
export function gitEditFilePath(repo: { path: string }, path: string): string {
  const sep = api().platform === 'win32' ? '\\' : '/';
  return `${String(repo.path).replace(/[\\/]$/, '')}${sep}${path.split('/').join(sep)}`;
}

export function gitStopDraftTimer(session: GitEditSession): void {
  if (session.draftTimer) clearTimeout(session.draftTimer);
  session.draftTimer = null;
}

/** The text of a file in edit mode, with the file's line breaks (CRLF stays CRLF). */
export function gitEditText(view: EditorView): string {
  const get = editorGlobal('cmGetText');
  return get ? get(view as never) : view.state.doc.toString();
}

/** Whether a file in edit mode has text that is not saved. */
export function gitEditDirty(session: GitEditSession): boolean {
  return gitEditText(session.view) !== session.saved;
}

function shareViewerDraft(change: unknown): void {
  pageDeps.shareViewerDraft(change as Parameters<typeof pageDeps.shareViewerDraft>[0]);
}

export function gitDropEditDraft(session: GitEditSession): void {
  if (session.kept === null || session.kept === undefined) return;
  session.kept = null;
  const change = { filePath: session.filePath, state: 'clean', content: session.saved };
  api().removeDraft?.(session.filePath, change);
  shareViewerDraft(change);
}

/** Write a session's unsaved text to the draft, or drop the draft. False when it could not be written. */
export function gitKeepEdit(session: GitEditSession): boolean {
  gitStopDraftTimer(session);
  if (!api().setDraft || !gitEditSessions.has(session)) return true;
  if (!gitEditDirty(session)) {
    gitDropEditDraft(session);
    return true;
  }
  const content = gitEditText(session.view);
  if (session.kept === content) return true;
  const draft = { content, base: session.saved };
  const result = api().setDraft?.(session.filePath, draft);
  if (!result?.ok) return false;
  session.kept = content;
  shareViewerDraft({ filePath: session.filePath, state: 'dirty', ...draft });
  return true;
}

/** The same file's unsaved text changed in another editor: this one follows. */
export function gitFollowDraft(session: GitEditSession, { state, content }: { state?: string; content?: unknown }): void {
  if (typeof content !== 'string') return;
  gitStopDraftTimer(session);
  session.kept = state === 'dirty' ? content : null;
  if (state !== 'dirty') session.saved = content;
  if (gitEditText(session.view) !== content) editorGlobal('cmSetText')?.(session.view as never, content);
  gitEditChanged(session);
}

export function bindGitEditEvents(): void {
  if (boundWindow === window || !window.addEventListener) return;
  boundWindow = window;
  window.addEventListener('viewer-drafts-changed', (event) => {
    const detail = (event as CustomEvent<{ filePath?: string; state?: string; content?: unknown }>).detail;
    for (const session of gitEditSessions) {
      if (session.filePath === detail?.filePath) gitFollowDraft(session, detail);
    }
  });
  // As the viewers: what is typed is kept before the window goes.
  window.addEventListener('beforeunload', (event) => {
    let kept = true;
    for (const session of gitEditSessions) if (!gitKeepEdit(session)) kept = false;
    if (kept) return;
    event.preventDefault();
    (event as unknown as { returnValue: unknown }).returnValue = false;
  });
}

/** A file leaves edit mode: its editor goes. */
export function gitDropEditSession(session: GitEditSession): void {
  gitStopDraftTimer(session);
  gitEditSessions.delete(session);
  session.view.destroy();
  session.host.remove();
}

// Who draws a file in edit mode (its Save button), by session: an edit outlives
// the element it was started in, as the History draws its panel again.
const editWatchers = new WeakMap<GitEditSession, Set<() => void>>();

/** What Save shows of a file in edit mode: nothing to save, unsaved text, or a save under way. */
export function gitEditState(session: GitEditSession): 'clean' | 'dirty' | 'saving' {
  if (session.busy) return 'saving';
  return gitEditDirty(session) ? 'dirty' : 'clean';
}

/** Hear when gitEditState may have changed; returns what stops it. */
export function gitWatchEdit(session: GitEditSession, listener: () => void): () => void {
  const watchers = editWatchers.get(session) ?? new Set();
  editWatchers.set(session, watchers);
  watchers.add(listener);
  return () => { watchers.delete(listener); };
}

function gitEditChanged(session: GitEditSession): void {
  for (const listener of [...(editWatchers.get(session) ?? [])]) listener();
}

// --- Drawing: the edit state is in the tab state, the store draws it ---

/** The list, redrawn with the files in edit mode (paintGitChanges without the diff). */
function repaintChanges(store: GitTabStore, state: GitTabState, repo: GitRepo, repaintDiff: boolean): void {
  prepareChanges(store, state, repo, repaintDiff);
  store.emit();
}

/** The diff pane, redrawn for `item` (paintGitDiff). */
function repaintDiff(store: GitTabStore, state: GitTabState, repo: GitRepo, item: Item | null): void {
  store.staleNote = '';
  requestDiff(store, state, repo, item);
  store.emit();
}

// --- Start, save, exit ---

export async function gitStartEdit(store: GitTabStore, repo: GitRepo, item: Item): Promise<void> {
  const state = tabState(store.project.id);
  const key = gitEditKey(repo, item.change.path);
  if (state.editors.has(key)) return;
  let result: EditFile | undefined;
  try { result = await api().readProjectGitEditFile(store.project.id, repo.path, item.change.path); } catch (err) { result = { ok: false, error: (err as Error).message }; }
  if (!result || !result.ok) {
    alertOnTarget(result?.error || 'Could not open this file.');
    return;
  }
  if (state.editors.has(key)) return;
  const host = document.createElement('div');
  host.className = 'git-edit-editor';
  const filePath = gitEditFilePath(repo, item.change.path);
  const session = { host, view: null as unknown as EditorView, version: result.version, saved: result.content ?? '', busy: false, filePath, kept: null, draftTimer: null } as GitEditSession;
  session.view = editor.createUnifiedMergeViewer(host, result.base as string, result.content as string, item.change.path, {
    readOnly: false, mergeControls: false, collapse: false,
    onDocChange: () => {
      gitEditChanged(session);
      gitStopDraftTimer(session);
      if (gitEditSessions.has(session)) session.draftTimer = setTimeout(() => gitKeepEdit(session), GIT_DRAFT_DELAY_MS);
    },
  }) as EditorView;
  // What an edit differs from: the text as the editor gives it back, its line breaks made one kind.
  session.saved = gitEditText(session.view);
  gitEditSessions.add(session);
  bindGitEditEvents();
  // Unsaved text kept for this file comes back.
  const draft = api().getDraft?.(filePath);
  if (draft) {
    const plain = (text: unknown): string => String(text).replace(/\r\n/g, '\n');
    session.kept = draft.content;
    if (plain(draft.content) !== plain(session.saved)) editorGlobal('cmSetText')?.(session.view as never, draft.content);
    // The file changed since those edits began: saving asks before overwriting it.
    if (plain(draft.base) !== plain(session.saved)) session.version = 'changed-since-draft';
  }
  // ⌘S in the editor.
  host.addEventListener('cm-save', (event) => {
    event.stopPropagation();
    void gitSaveEdit(store, repo, item, session);
  });
  state.editors.set(key, session);
  repaintChanges(store, state, repo, false);
  repaintDiff(store, state, repo, item);
  session.view.focus();
}

export async function gitSaveEdit(store: GitTabStore, repo: GitRepo, item: Item, session: GitEditSession, { force = false }: { force?: boolean } = {}): Promise<void> {
  if (session.busy || (!force && !gitEditDirty(session))) return;
  const text = gitEditText(session.view);
  session.busy = true;
  gitEditChanged(session);
  let result: EditFile | undefined;
  try { result = await api().saveProjectGitEditFile(store.project.id, repo.path, item.change.path, text, force ? null : session.version); } catch (err) { result = { ok: false, error: (err as Error).message }; }
  session.busy = false;
  if (result && result.ok) {
    session.version = result.version;
    session.saved = text;
    gitKeepEdit(session);
    gitEditChanged(session);
    // The lists, with the edit to stage.
    await refreshRepositories(store);
    return;
  }
  gitEditChanged(session);
  if (result && result.code === 'CHANGED') {
    const name = pathBasename(item.change.path) || item.change.path;
    const overwrite = await pageDeps.gitChangesConfirm({
      title: `“${name}” changed on disk`,
      detail: 'It changed after you started editing it, perhaps by an agent. Saving puts your text in its place, and what changed on disk is lost.',
      confirm: 'Overwrite',
    });
    if (overwrite) await gitSaveEdit(store, repo, item, session, { force: true });
    return;
  }
  alertOnTarget(result?.error || 'Could not save the file.');
}

/** Back to the diff, read again; what is not saved is dropped, once the user agrees. */
export async function gitExitEdit(store: GitTabStore, repo: GitRepo, item: Item): Promise<void> {
  const state = tabState(store.project.id);
  const key = gitEditKey(repo, item.change.path);
  const session = state.editors.get(key) as GitEditSession | undefined;
  if (!session) return;
  if (gitEditDirty(session)) {
    const name = pathBasename(item.change.path) || item.change.path;
    const discard = await pageDeps.gitChangesConfirm({
      title: `Discard your changes to “${name}”?`,
      detail: 'They are not saved, and leaving edit mode drops them.',
      confirm: 'Discard',
    });
    if (!discard || state.editors.get(key) !== session) return;
  }
  gitDropEditDraft(session);
  state.editors.delete(key);
  gitDropEditSession(session);
  for (const side of ['unstaged', 'staged', 'merge']) state.diffs.delete(gitDiffKey(repo, side, item.change.path));
  await refreshRepositories(store);
}
