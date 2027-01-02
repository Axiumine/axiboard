// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The message of a commit of what is staged in one repository. What is written is kept per repository while the
// program runs; the computer can suggest a message. While the commit runs, what its hooks print is shown, and esc stops
// git and the hooks, as on the desktop. What a commit that did not go through said stays in the panel, and the notice
// says its last lines. A commit started before the view was left, or in another window, is waited for here as one of
// this panel's own.
import { canCommitWith, clearCommitDraft, commitDoneText, commitDraft, commitErrorText, commitOutcome, expectedBranch, setCommitDraft } from '@axiboard/shared/git-commit';
import type { Repository } from '@axiboard/shared/remote/dto-git';
import { isStaged } from '@axiboard/shared/git-staging';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { changesOf, repoName } from './changes-rows';
import { CommitFailure, CommitLines, useCommitOutput } from './commit-output';
import { lastLines } from './failure';
import { useGitRunning } from './git-running';
import type { GitRunning } from '../../link/link';
import type { KeyBinding } from '../../ui/contract';
import { messageOf, useKeys, useShell } from '../../ui/hooks';
import { outputText } from '../../ui/plain-text';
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

/**
 * The commit of this repository that runs for any window; one that goes through closes a panel that did not send it,
 * and of one the panel waited for that does not, what it said stays here.
 */
function useRunningHere({ id, repo, onDone }: CommitPanelProps, own: string | null, failed: (why: string) => void): GitRunning | undefined {
  const waited = useRef(false);
  const running = useGitRunning(id, (ended) => {
    if (own !== null || ended.folder !== repo.path || ended.actionId !== 'commitStaged') return;
    if (!ended.error) onDone(true);
    else if (waited.current) failed(outputText(commitErrorText(ended.error)));
    waited.current = false;
  });
  const here = running?.find((run) => run.folder === repo.path && run.actionId === 'commitStaged');
  // Once for each read of what runs: a draw between a commit's end and the next read must not wait for it again.
  useEffect(() => {
    if (here) waited.current = true;
  }, [here]);
  return here;
}

function useCommit(props: CommitPanelProps) {
  const { id, repo, onDone } = props;
  const { link, dialogs } = useShell();
  const message = useMessage(props);
  const output = useCommitOutput(repo.path);
  const [own, setBusy] = useState<'Committing…' | 'Writing…' | null>(null);
  const [failure, setFailure] = useState('');
  const running = useRunningHere(props, own, setFailure);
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
      setFailure('');
      const outcome = commitOutcome(await link.request('commit-project-git-staged', id, repo.path, message.text.trim(), expectedBranch(repo)));
      if (!outcome.ok) {
        // Git and its hooks may colour what they print.
        const why = outputText(commitErrorText(outcome.error));
        setFailure(why);
        throw new Error(lastLines(why));
      }
      clearCommitDraft(id, repo.path);
      dialogs.notice(commitDoneText({ hash: outcome.hash, branch: repo.detached ? undefined : repo.branch }, message.text));
      onDone(true);
    });
  const cancel = (): void => void link.request('cancel-git-graph-action', id, repo.path, 'commitStaged').catch((error: unknown) => dialogs.notice(messageOf(error), 'error'));
  return { message, busy, failure, suggest, commit, cancel, lines: running ? running.lines.map(outputText) : output.lines };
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

/** With nothing staged, what can be done from here in this repository; '' with something staged. */
function unstagedText(repo: Repository): string {
  const changes = changesOf(repo);
  if (changes.some(isStaged)) return '';
  // A merge that changes no file is still to be committed.
  if (!changes.length) return repo.operation === 'merge' ? '' : `There is nothing to commit in ${repoName(repo)}: esc goes back.`;
  return `Nothing is staged in ${repoName(repo)}: esc goes to the list, where s on a file stages it and a stages all.`;
}

/** What is about to be committed, and where. */
function stagedText(repo: Repository): string {
  const staged = changesOf(repo).filter(isStaged).length;
  return `${staged} staged ${staged === 1 ? 'file' : 'files'} on ${repo.detached ? 'a detached HEAD' : (repo.branch ?? 'HEAD')} of ${repoName(repo)}`;
}

export function CommitPanel(props: CommitPanelProps): ReactNode {
  const { repo, focused, onDone } = props;
  const theme = useTheme();
  const { link } = useShell();
  const commit = useCommit(props);
  const unstaged = unstagedText(repo);
  const write = link.has('get-project-git-commit-message') ? [{ key: 'ctrl+g', label: 'write message', run: () => void commit.suggest() }] : [];
  useKeys(focused, [{ key: 'ctrl+s', label: 'commit', run: () => void commit.commit() }, ...write, ...leaveKeys(commit, () => onDone(false))]);
  return (
    <box flexDirection="column" flexGrow={1} paddingLeft={1} paddingRight={1}>
      <text fg={theme.accent}>
        <b>Commit</b>
      </text>
      <text fg={theme.muted}>{stagedText(repo)}</text>
      {unstaged ? <Message text={unstaged} tone="warning" /> : null}
      {repo.detached ? <Message text={DETACHED} tone="warning" /> : null}
      <box flexDirection="row" flexShrink={0}>
        <TextField key={commit.message.version} value={commit.message.text} onChange={commit.message.write} focused={focused && !commit.busy} multiline placeholder="Message" />
      </box>
      {commit.busy ? <Message text={commit.busy} /> : null}
      {commit.failure && !commit.busy ? <CommitFailure text={commit.failure} focused={focused} /> : <CommitLines lines={commit.lines} />}
      <text fg={theme.muted}>{commit.busy === 'Committing…' ? 'esc stops git and its hooks' : 'ctrl+s commits · ctrl+g writes a message · esc leaves'}</text>
    </box>
  );
}
