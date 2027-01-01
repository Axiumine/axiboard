// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The message of a commit of what is staged in one repository. What is written is kept per repository while the
// program runs; the computer can suggest a message. While the commit runs, what its hooks print is shown, and esc stops
// git and the hooks, as on the desktop. A commit started before the view was left, or in another window, is waited for
// here as one of this panel's own.
import { canCommitWith, clearCommitDraft, commitDoneText, commitDraft, commitErrorText, commitOutcome, expectedBranch, setCommitDraft } from '@axiboard/shared/git-commit';
import type { Repository } from '@axiboard/shared/remote/dto-git';
import { isStaged } from '@axiboard/shared/git-staging';
import { useState, type ReactNode } from 'react';
import { changesOf, repoName } from './changes-rows';
import { CommitLines, useCommitOutput } from './commit-output';
import { useGitRunning } from './git-running';
import type { GitRunning } from '../../link/link';
import type { KeyBinding } from '../../ui/contract';
import { messageOf, useKeys, useShell } from '../../ui/hooks';
import { plainText } from '../../ui/plain-text';
import { Message } from '../../ui/state';
import { TextField } from '../../ui/text-field';
import { useTheme } from '../../ui/theme';

const DETACHED = 'HEAD is detached: this commit will be on no branch. Create a branch afterwards to keep it.';

export interface CommitPanelProps {
  readonly id: string;
  readonly repo: Repository;
  readonly focused: boolean;
  /** `committed`: a commit was made; else the user left. */
  readonly onDone: (committed: boolean) => void;
}

/** The message and what changes it: the user, and the computer's suggestion. */
function useMessage({ id, repo }: CommitPanelProps) {
  const [message, setMessage] = useState(() => ({ text: commitDraft(id, repo.path), version: 0 }));
  const write = (text: string): void => {
    setCommitDraft(id, repo.path, text);
    setMessage((was) => ({ ...was, text }));
  };
  const replace = (text: string): void => {
    setCommitDraft(id, repo.path, text);
    setMessage((was) => ({ text, version: was.version + 1 }));
  };
  return { ...message, write, replace };
}

/** The commit of this repository that runs for any window; one that goes through closes a panel that did not send it. */
function useRunningHere({ id, repo, onDone }: CommitPanelProps, own: string | null): GitRunning | undefined {
  const running = useGitRunning(id, (ended) => {
    if (own === null && ended.folder === repo.path && ended.actionId === 'commitStaged' && !ended.error) onDone(true);
  });
  return running?.find((run) => run.folder === repo.path && run.actionId === 'commitStaged');
}

function useCommit(props: CommitPanelProps) {
  const { id, repo, onDone } = props;
  const { link, dialogs } = useShell();
  const message = useMessage(props);
  const output = useCommitOutput(repo.path);
  const [own, setBusy] = useState<'Committing…' | 'Writing…' | null>(null);
  const running = useRunningHere(props, own);
  const busy = own ?? (running ? 'Committing…' : null);
  const run = async (doing: 'Committing…' | 'Writing…', call: () => Promise<void>): Promise<void> => {
    if (busy) return;
    setBusy(doing);
    try {
      await call();
    } catch (error) {
      dialogs.notice(messageOf(error), 'error');
    }
    setBusy(null);
  };
  const suggest = () =>
    run('Writing…', async () => {
      const answer = await link.request('get-project-git-commit-message', id, repo.path);
      if (answer.ok && answer.message) message.replace(answer.message);
      else dialogs.notice(answer.empty ? 'Nothing is staged to write a message for.' : answer.error || 'No message could be written.', 'error');
    });
  const commit = () =>
    run('Committing…', async () => {
      if (!canCommitWith(message.text)) return;
      output.clear();
      const outcome = commitOutcome(await link.request('commit-project-git-staged', id, repo.path, message.text.trim(), expectedBranch(repo)));
      // Git and its hooks may colour what they print.
      if (!outcome.ok) throw new Error(plainText(commitErrorText(outcome.error)));
      clearCommitDraft(id, repo.path);
      dialogs.notice(commitDoneText({ hash: outcome.hash, branch: repo.detached ? undefined : repo.branch }, message.text));
      onDone(true);
    });
  const cancel = (): void => void link.request('cancel-git-graph-action', id, repo.path, 'commitStaged').catch((error: unknown) => dialogs.notice(messageOf(error), 'error'));
  return { message, busy, suggest, commit, cancel, lines: running ? running.lines.map(plainText) : output.lines };
}

/** While git and its hooks run, esc stops them; else it leaves the panel. */
function leaveKeys({ busy, cancel }: ReturnType<typeof useCommit>, leave: () => void): KeyBinding[] {
  if (busy === 'Committing…') {
    return [
      { key: 'escape', label: 'stop the commit', run: cancel },
      { key: 'x', run: cancel },
    ];
  }
  return [{ key: 'escape', label: 'cancel', run: leave }];
}

export function CommitPanel(props: CommitPanelProps): ReactNode {
  const { repo, focused, onDone } = props;
  const theme = useTheme();
  const { link } = useShell();
  const commit = useCommit(props);
  const staged = changesOf(repo).filter(isStaged).length;
  const write = link.has('get-project-git-commit-message') ? [{ key: 'ctrl+g', label: 'write message', run: () => void commit.suggest() }] : [];
  useKeys(focused, [{ key: 'ctrl+s', label: 'commit', run: () => void commit.commit() }, ...write, ...leaveKeys(commit, () => onDone(false))]);
  return (
    <box flexDirection="column" flexGrow={1} paddingLeft={1} paddingRight={1}>
      <text fg={theme.accent}>
        <b>Commit</b>
      </text>
      <text fg={theme.muted}>{`${staged} staged ${staged === 1 ? 'file' : 'files'} on ${repo.detached ? 'a detached HEAD' : (repo.branch ?? 'HEAD')} of ${repoName(repo)}`}</text>
      {repo.detached ? <Message text={DETACHED} tone="warning" /> : null}
      <box flexDirection="row" flexShrink={0}>
        <TextField key={commit.message.version} value={commit.message.text} onChange={commit.message.write} focused={focused && !commit.busy} multiline placeholder="Message" />
      </box>
      {commit.busy ? <Message text={commit.busy} /> : null}
      <CommitLines lines={commit.lines} />
      <text fg={theme.muted}>{commit.busy === 'Committing…' ? 'esc stops git and its hooks' : 'ctrl+s commits · ctrl+g writes a message · esc leaves'}</text>
    </box>
  );
}
