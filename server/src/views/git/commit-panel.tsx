// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The message of a commit of what is staged in one repository. What is written is kept per repository while the
// program runs; the computer can suggest a message.
import { canCommitWith, clearCommitDraft, commitDraft, commitOutcome, expectedBranch, setCommitDraft } from '@axiboard/shared/git-commit';
import type { Repository } from '@axiboard/shared/remote/dto-git';
import { isStaged } from '@axiboard/shared/git-staging';
import { useState, type ReactNode } from 'react';
import { changesOf, repoName } from './changes-rows';
import { messageOf, useKeys, useShell } from '../../ui/hooks';
import { Message } from '../../ui/state';
import { TextField } from '../../ui/text-field';
import { useTheme } from '../../ui/theme';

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

function useCommit(props: CommitPanelProps) {
  const { id, repo, onDone } = props;
  const { link, dialogs } = useShell();
  const message = useMessage(props);
  const [busy, setBusy] = useState<'Committing…' | 'Writing…' | null>(null);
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
      const outcome = commitOutcome(await link.request('commit-project-git-staged', id, repo.path, message.text.trim(), expectedBranch(repo)));
      if (!outcome.ok) throw new Error(outcome.error);
      clearCommitDraft(id, repo.path);
      dialogs.notice(outcome.hash ? `Committed ${outcome.hash.slice(0, 8)}` : 'Committed');
      onDone(true);
    });
  return { message, busy, suggest, commit };
}

export function CommitPanel(props: CommitPanelProps): ReactNode {
  const { repo, focused, onDone } = props;
  const theme = useTheme();
  const { link } = useShell();
  const commit = useCommit(props);
  const staged = changesOf(repo).filter(isStaged).length;
  useKeys(focused, [{ key: 'ctrl+s', label: 'commit', run: () => void commit.commit() }, ...(link.has('get-project-git-commit-message') ? [{ key: 'ctrl+g', label: 'write message', run: () => void commit.suggest() }] : []), { key: 'escape', label: 'cancel', run: () => onDone(false) }]);
  return (
    <box flexDirection="column" flexGrow={1} paddingLeft={1} paddingRight={1}>
      <text fg={theme.accent}>
        <b>Commit</b>
      </text>
      <text fg={theme.muted}>{`${staged} staged ${staged === 1 ? 'file' : 'files'} on ${repo.detached ? 'a detached HEAD' : (repo.branch ?? 'HEAD')} of ${repoName(repo)}`}</text>
      <box flexDirection="row" flexShrink={0}>
        <TextField key={commit.message.version} value={commit.message.text} onChange={commit.message.write} focused={focused && !commit.busy} multiline placeholder="Message" />
      </box>
      {commit.busy ? <Message text={commit.busy} /> : null}
      <text fg={theme.muted}>ctrl+s commits · ctrl+g writes a message · esc leaves</text>
    </box>
  );
}
