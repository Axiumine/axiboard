// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Write commit message button (git-commit-message-button.js in
// TypeScript): in the Commit Staged Changes dialog, a button above the message
// that writes it from what is staged, by rules and with no AI (main's
// commit-message.js). It never sends: committing stays the user's.
//
// A message already there is replaced without asking: it is typed over as an
// edit of the user's own, so Ctrl+Z (⌘Z) brings it back.
import { createPortal } from 'react-dom';
import { ICONS } from '../../ui/icons';
import { mountIsland, unmountIsland } from '../../app/mount';
import { gitCommitToast, registerCommitInputAction } from './commit-dialog';
import type { CommitInputContext } from './commit-dialog';
import type { GitCommitMessageAnswer } from '../../../common/ipc/git-changes-answers';
import { fieldsIn } from '../../../common/unknown-values';
import { maybe } from '../../../common/maybe';
import type { Optional } from '../../../common/maybe';

const GIT_COMMIT_GENERATE_LABEL = 'Write commit message';
const GIT_COMMIT_GENERATE_TITLE = 'Write a message from the staged changes (no AI). Ctrl+Z brings back what was there.';
const GIT_COMMIT_NOTHING_STAGED = 'Nothing is staged';

/** The message's field; a stand-in of a test may be unable to select in it. */
type MessageField = Pick<HTMLTextAreaElement, 'focus' | 'value' | 'scrollTop'> & Optional<Pick<HTMLTextAreaElement, 'select' | 'setSelectionRange'>>;

/** Put `message` in the field so that the field's own undo covers it. */
export function gitCommitTypeMessage(context: Pick<CommitInputContext, 'input' | 'setMessage'>, message: string): void {
  const input: MessageField = context.input;
  input.focus();
  if (input.value !== message) {
    input.select?.();
    // insertText fires `input`, which the dialog takes as typing.
    // execCommand is the only way to type text that the field's own undo covers.
    // noinspection JSDeprecatedSymbols
    // eslint-disable-next-line @typescript-eslint/no-deprecated, sonarjs/deprecation -- the only way to type text that the field's own undo covers
    const typed = typeof document.execCommand === 'function' && document.execCommand('insertText', false, message);
    if (!typed || input.value !== message) context.setMessage(message);
  }
  // The subject, not the end of a long list of files.
  input.setSelectionRange?.(0, 0);
  input.scrollTop = 0;
}

/** The button: its icon, whether it can be used and why not. */
export function GitCommitGenerateButton({ icon, on, title, onClick }: Readonly<{ icon: string; on: boolean; title: string; onClick: () => void }>) {
  // nosemgrep: typescript.react.security.audit.react-dangerouslysetinnerhtml.react-dangerouslysetinnerhtml -- the icon is the app's own SVG (ICONS.sparkle)
  return <button type="button" className="git-commit-generate-btn" aria-label={GIT_COMMIT_GENERATE_LABEL} disabled={!on} title={title} onClick={onClick} dangerouslySetInnerHTML={{ __html: icon }} />;
}

/** The root of the last dialog's button: a dialog closes on its own, so the next one takes it away. */
let lastRoot: Element | null = null;

/** Put what main answered in the field, or say why there is nothing to put. */
function takeAnswer(context: CommitInputContext, result: GitCommitMessageAnswer | null | undefined, onNothingStaged: () => void): void {
  // Closed, or committing, meanwhile: the message stays as it is.
  if (maybe(context.input.isConnected) === false || context.input.disabled) return;
  if (!result || !result.ok) gitCommitToast((result && result.error) || 'Could not read the staged changes.');
  else if (result.empty) onNothingStaged();
  else gitCommitTypeMessage(context, String(result.message));
}

/** What a click does: the message of what is staged, put in the field; one at a time. */
function commitMessageWriter(context: CommitInputContext, onNothingStaged: () => void): () => Promise<void> {
  // Not by disabling the button: a commit started meanwhile would leave it so.
  let writing = false;
  return async function write(): Promise<void> {
    if (writing) return;
    writing = true;
    let result: GitCommitMessageAnswer | null | undefined;
    try {
      result = await window.api.getProjectGitCommitMessage(context.projectId, context.repoPath);
    } catch (err) {
      result = { error: err instanceof Error ? err.message : String(fieldsIn(err).message) };
    } finally {
      writing = false;
    }
    takeAnswer(context, result, onNothingStaged);
  };
}

/**
 * The button in the dialog's slot of input actions (a React root of its own,
 * never in the page, portalled to the end of the slot): there is no element
 * for the caller to add.
 */
export function gitCommitGenerateButton(context: CommitInputContext): void {
  if (typeof maybe(window.api)?.getProjectGitCommitMessage !== 'function') return;
  if (lastRoot) unmountIsland(lastRoot, { sync: true });
  const root = document.createElement('div');
  lastRoot = root;
  const icon = ICONS.sparkle(14);
  let state = { on: false, title: 'Reading the repository…' };
  const paint = (): void => {
    if (lastRoot !== root) return;
    mountIsland(
      root,
      createPortal(
        <GitCommitGenerateButton
          icon={icon}
          on={state.on}
          title={state.title}
          onClick={() => {
            void write();
          }}
        />,
        context.slot,
      ),
      { sync: true },
    );
  };
  const enable = (on: boolean, title: string): void => {
    state = { on, title };
    paint();
  };
  const write = commitMessageWriter(context, () => enable(false, GIT_COMMIT_NOTHING_STAGED));
  paint();
  void context.ready.then((target) => {
    if (target && target.stagedFiles.length) enable(true, GIT_COMMIT_GENERATE_TITLE);
    else enable(false, target ? GIT_COMMIT_NOTHING_STAGED : 'The repository could not be read');
  });
}

/** Add the button to every Commit Staged Changes dialog (once, when the island installs). */
// The legacy script registered the button once, when it ran: installing
// twice (the golden test installs on every page it loads) must not add it twice.
let installed = false;

export function installCommitMessageButton(): void {
  if (installed) return;
  installed = true;
  registerCommitInputAction(gitCommitGenerateButton);
}
