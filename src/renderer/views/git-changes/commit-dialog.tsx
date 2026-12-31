// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Commit Staged Changes (git-commit-dialog.js in TypeScript): the one commit
// flow of the History tab and the Changes tab. openCommitDialog() reads what is
// checked out and staged, takes the message, and runs git-actions.js's
// commitStaged through runGitGraphAction. The dialog itself is the legacy
// git-graph-dialogs.js's gitGraphOpenDialog, read when the dialog opens.
//
// The slot above the message (.git-commit-input-actions) is for actions on the
// message: registerCommitInputAction() adds one to every dialog.
import { createPortal } from 'react-dom';
import { mountIsland, unmountIsland } from '../../app/mount';
import { escapeAttr, escapeHtml } from '../../ui/utils';
import { pageBody } from '../../ui/overlay-target';
import { pageDeps } from './page-deps';
import { maybe } from '../../../common/maybe';
import { present } from '../../../common/present';
import { fieldsIn, textIfAny, textOr } from '../../../common/unknown-values';
import type { GitChange, GitInfoAnswer, GitRepo } from '../../../common/ipc/git-changes-answers';

/** What a commit of a folder would take now, and onto what. */
export interface CommitTarget {
  branch: string;
  detached: boolean;
  head: string;
  stagedFiles: GitChange[];
}

/**
 * What an input action gets: `ready` resolves to the target once the
 * repository has been read, or to null when it could not be.
 */
export interface CommitInputContext {
  projectId: string;
  repoPath: string;
  input: HTMLTextAreaElement;
  slot: HTMLElement;
  getMessage: () => string;
  setMessage: (text: unknown) => void;
  ready: Promise<CommitTarget | null>;
}

/** It returns the element to put in the slot; one that draws into the slot itself returns nothing. */
export type CommitInputBuild = ((context: CommitInputContext) => Element | null | undefined) | ((context: CommitInputContext) => void);

export interface CommitResult {
  ok?: boolean;
  error?: string;
  hash?: string;
  branch?: string;
}

const gitCommitInputActions: CommitInputBuild[] = [];
// `${projectId}\0${repoPath}` -> a message not committed yet, so that Escape
// does not throw typed text away.
const gitCommitDrafts = new Map<string, string>();

/**
 * `build(context)` returns an element for the slot, or nothing (drawing into context.slot itself). Change the
 * message with setMessage, which also updates the Commit button.
 */
export function registerCommitInputAction(build: CommitInputBuild): void {
  if (typeof build === 'function') gitCommitInputActions.push(build);
}

/** The repository at `repoPath` in what main read of the project's; why there is none to commit to is thrown. */
function repositoryAt(result: GitInfoAnswer | null | undefined, repoPath: string): GitRepo {
  if (!result || !result.ok) throw new Error((result && result.error) || 'Could not read the repository.');
  const repo = (result.repositories || []).find((item) => item.path === repoPath);
  if (!repo || !repo.git) throw new Error('This folder is not a Git repository.');
  if (repo.error) throw new Error(repo.error);
  return repo;
}

/** What a commit of `repoPath` would take now, and onto what. */
export async function gitCommitReadTarget(projectId: string, repoPath: string): Promise<CommitTarget> {
  const repo = repositoryAt(await window.api.getProjectGitInfo(projectId), repoPath);
  const stagedFiles = (maybe(repo.changes) || []).filter((change) => change.status !== 'conflicted' && !!change.indexStatus && change.indexStatus !== ' ' && change.indexStatus !== '?');
  return { branch: repo.branch || '', detached: !!repo.detached, head: repo.head || '', stagedFiles };
}

export function gitCommitBranchLabel(target: Pick<CommitTarget, 'branch' | 'detached' | 'head'>): string {
  if (target.detached) {
    const at = target.head ? ` at ${target.head}` : '';
    return `detached HEAD${at}`;
  }
  // Before the first commit git cannot yet say what HEAD is called.
  return target.branch || 'first commit';
}

export function gitCommitCountLabel(count: number): string {
  if (!count) return 'No staged files';
  return `${count} staged file${count === 1 ? '' : 's'}`;
}

export function gitCommitErrorText(error: unknown): string {
  const text = textOr(error, 'Git could not commit.');
  if (/"commitStaged" was cancelled$/.test(text)) return 'The commit was cancelled.';
  if (/"commitStaged" timed out$/.test(text)) return 'The commit took too long and was stopped: a hook may be stuck.';
  return text;
}

export function gitCommitDoneText(result: { hash?: string; branch?: string }, message: unknown): string {
  const subject =
    String(message)
      .split('\n')
      .map((line) => line.trim())
      .find(Boolean) || '';
  const short = subject.length > 72 ? `${subject.slice(0, 71)}…` : subject;
  const where = result.branch ? `to ${result.branch}` : '(detached HEAD)';
  return `Committed ${(result.hash || '').slice(0, 8)} ${where}: ${short}`;
}

/** The root of the toast on screen (one at a time). */
let toastRoot: Element | null = null;

/** A line that says what happened and goes away; a click closes it sooner. */
export function gitCommitToast(text: string): void {
  if (typeof document === 'undefined' || !maybe(document.body)) return;
  if (toastRoot) unmountIsland(toastRoot, { sync: true });
  // Its React root is an element of its own, never in the page: the toast is portalled to the end of the body.
  const root = document.createElement('div');
  toastRoot = root;
  const close = (): void => {
    if (toastRoot !== root) return;
    toastRoot = null;
    unmountIsland(root, { sync: true });
  };
  mountIsland(
    root,
    createPortal(
      <div className="git-commit-toast" role="status" onClick={close}>
        {text}
      </div>,
      pageBody(),
    ),
    { sync: true },
  );
  const timer = maybe<{ unref?: () => void }>(setTimeout(close, 6000));
  timer?.unref?.();
}

/** The toast, or the page's stand-in for it (gitCommitToastStandIn: the node tests' fake DOM). */
function showCommitToast(text: string): void {
  pageDeps.gitCommitToastStandIn(text);
}

/** History and Changes read the repository again: now when on screen, else when next shown. */
function gitCommitRefreshViews(projectId: string): void {
  pageDeps.gitGraphRefreshAfterCommit(projectId);
  pageDeps.gitChangesRefreshAfterCommit(projectId);
}

function errorMessage(err: unknown): string {
  return err instanceof Error ? err.message : String(fieldsIn(err).message);
}

/** The element of the dialog that `selector` names: the dialog's own markup has it. */
function partOf(dialog: HTMLElement, selector: string): HTMLElement {
  return present(dialog.querySelector<HTMLElement>(selector), selector);
}

/** `value`, kept as it is, for the calls that take text: a dialog opened with nothing says so (the overload says these are text). */
function asText(value: string | undefined): string;
function asText(value: string | undefined): unknown {
  return value;
}

/** Who hears how the dialog ended. */
type Done = (result: CommitResult | null) => void;

function commitBodyHtml(repoPath: string | undefined): string {
  const repoName = String(repoPath).split(/[\\/]/).filter(Boolean).pop() || String(repoPath);
  const commitKey = typeof navigator !== 'undefined' && /Mac/.test(navigator.platform || '') ? '⌘+Enter' : 'Ctrl+Enter';
  return `
      <div class="git-commit-target">
        <span class="git-commit-repo" title="${escapeAttr(repoPath)}">${escapeHtml(repoName)}</span>
        <span class="git-commit-branch">Reading repository…</span>
        <span class="git-commit-count"></span>
      </div>
      <div class="gg-dialog-warning git-commit-detached" role="alert" hidden></div>
      <div class="gg-field">
        <div class="git-commit-input-head">
          <label class="gg-field-label" for="git-commit-message">Message</label>
          <span class="git-commit-input-actions"></span>
        </div>
        <textarea id="git-commit-message" class="gg-field-input" rows="7" placeholder="Subject, then a blank line and the details"></textarea>
        <div class="git-commit-hint">The first line is the subject. ${commitKey} commits, Esc cancels.</div>
      </div>`;
}

/** One open Commit Staged Changes dialog: its parts, and what it has read of the repository. */
class CommitDialog {
  private readonly key: string;
  private readonly pid: string;
  private readonly path: string;
  private readonly resolve: Done;
  private target: CommitTarget | null = null;
  private readonly handle: ReturnType<typeof pageDeps.gitGraphOpenDialog>;
  private readonly input: HTMLTextAreaElement;
  private readonly slot: HTMLElement;
  private readonly primary: HTMLButtonElement;

  constructor(projectId: string | undefined, repoPath: string | undefined, resolve: Done) {
    this.key = `${projectId}\u0000${repoPath}`;
    this.pid = asText(projectId);
    this.path = asText(repoPath);
    this.resolve = resolve;
    this.handle = this.open(commitBodyHtml(repoPath));
    const { dialog } = this.handle;
    dialog.className += ' git-commit-dialog';
    this.input = present(dialog.querySelector<HTMLTextAreaElement>('#git-commit-message'), '#git-commit-message');
    this.slot = partOf(dialog, '.git-commit-input-actions');
    this.primary = present(dialog.querySelector<HTMLButtonElement>('.gg-dialog-primary'), '.gg-dialog-primary');
    this.input.value = gitCommitDrafts.get(this.key) || '';
    if (typeof this.input.setSelectionRange === 'function') this.input.setSelectionRange(this.input.value.length, this.input.value.length);
    this.input.oninput = () => {
      this.remember();
      this.sync();
    };
    this.sync();
  }

  /** Read the repository, then give each input action its place. */
  start(): void {
    const ready = this.readTarget();
    const context: CommitInputContext = {
      projectId: this.pid,
      repoPath: this.path,
      input: this.input,
      slot: this.slot,
      getMessage: () => this.input.value,
      setMessage: (text) => {
        this.setMessage(text);
      },
      ready,
    };
    addInputActions(context);
  }

  private open(bodyHtml: string): ReturnType<typeof pageDeps.gitGraphOpenDialog> {
    return pageDeps.gitGraphOpenDialog({
      title: 'Commit Staged Changes',
      bodyHtml,
      primaryLabel: 'Commit',
      focusSelector: '#git-commit-message',
      // A button of the slot keeps its own Enter, and Enter in the message is a new line.
      modifierEnterOnly: true,
      canSubmit: () => this.canCommit(),
      // While git (and the hooks) run, Cancel and Escape stop them.
      onBusyCancel: () => {
        void window.api.cancelGitGraphAction(this.pid, this.path, 'commitStaged');
      },
      onCancel: () => this.resolve(null),
      onSubmit: () => this.submit(),
      onIdle: () => this.sync(),
    });
  }

  private canCommit(): boolean {
    return !!(this.target && this.target.stagedFiles.length && this.input.value.trim());
  }

  private sync(): void {
    this.primary.disabled = !this.canCommit();
  }

  private remember(): void {
    if (this.input.value) gitCommitDrafts.set(this.key, this.input.value);
    else gitCommitDrafts.delete(this.key);
  }

  private setMessage(text: unknown): void {
    this.input.value = textIfAny(text);
    this.remember();
    this.sync();
  }

  private async readTarget(): Promise<CommitTarget | null> {
    const { dialog } = this.handle;
    try {
      this.target = await gitCommitReadTarget(this.pid, this.path);
    } catch (err) {
      this.target = null;
      partOf(dialog, '.git-commit-branch').textContent = '';
      this.handle.showError(errorMessage(err));
      this.sync();
      return null;
    }
    showTarget(dialog, this.target);
    this.sync();
    return this.target;
  }

  private async submit(): Promise<void> {
    const message = this.input.value;
    let result: CommitResult | null | undefined;
    try {
      const current = present(this.target, 'target of the commit');
      result = await window.api.runGitGraphAction(this.pid, this.path, 'commitStaged', {
        message,
        expectedBranch: current.detached ? 'HEAD' : current.branch || undefined,
      });
    } catch (err) {
      result = { error: errorMessage(err) };
    }
    // A hook can change files and the index even when it stops the commit.
    gitCommitRefreshViews(this.pid);
    if (!result || result.error || !result.ok) {
      await this.readTarget();
      throw new Error(gitCommitErrorText(result && result.error));
    }
    gitCommitDrafts.delete(this.key);
    this.handle.close();
    showCommitToast(gitCommitDoneText(result, message));
    this.resolve(result);
  }
}

/** The branch, the number of staged files and, with HEAD detached, the warning. */
function showTarget(dialog: HTMLElement, target: CommitTarget): void {
  partOf(dialog, '.git-commit-branch').textContent = `Branch: ${gitCommitBranchLabel(target)}`;
  partOf(dialog, '.git-commit-count').textContent = gitCommitCountLabel(target.stagedFiles.length);
  const warning = partOf(dialog, '.git-commit-detached');
  warning.hidden = !target.detached;
  if (target.detached) warning.textContent = 'HEAD is detached: this commit will be on no branch. Create a branch afterwards to keep it.';
}

function addInputActions(context: CommitInputContext): void {
  for (const build of gitCommitInputActions) {
    try {
      const element = build(context);
      if (element) context.slot.appendChild(element); // a builder may also draw into the slot itself (the Write button does, through React)
    } catch (err) {
      console.error('[git-commit] an input action failed', err);
    }
  }
}

/**
 * Ask for a message and commit what is staged in `repoPath`, a folder
 * attached to the project. Resolves { ok, hash, branch } after a commit, or
 * null when the dialog was cancelled. A failure stays in the dialog, with
 * git's own words and the message as typed.
 */
export function openCommitDialog({ projectId, repoPath }: { projectId?: string; repoPath?: string } = {}): Promise<CommitResult | null> {
  return new Promise((resolve) => {
    new CommitDialog(projectId, repoPath, resolve).start();
  });
}
