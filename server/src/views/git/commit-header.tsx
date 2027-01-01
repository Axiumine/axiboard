// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What is said of an open commit: its hash, its parents (a press opens one), its people and dates, and its message.
import type { CommitInfo } from '@axiboard/shared/remote/dto-git';
import type { ReactNode } from 'react';
import { plainText } from '../../ui/plain-text';
import { useTheme } from '../../ui/theme';
import { Avatar } from './avatar';
import { IssueText } from './issue-text';
import { MessageText } from './message-text';

const when = (date: string): string => new Date(date).toLocaleString('en-GB');

function Parents({ parents, onParent }: Readonly<{ parents: readonly string[]; onParent: (hash: string) => void }>): ReactNode {
  const theme = useTheme();
  if (!parents.length) return <text fg={theme.muted}>Parents: none (root commit)</text>;
  return (
    <box flexDirection="row" flexShrink={0}>
      <text fg={theme.muted}>{'Parents: '}</text>
      {parents.map((parent, at) => (
        <text key={parent} fg={theme.accent} onMouseDown={() => onParent(parent)}>
          {(at ? ', ' : '') + parent.slice(0, 10)}
        </text>
      ))}
    </box>
  );
}

export interface CommitHeaderProps {
  readonly commit: CommitInfo;
  /** The repository's folder, by whose Issue Linking the subject's issues are links. */
  readonly folder: string;
  readonly markdown: boolean;
  /** Where the author's picture is read from; null where pictures are off. */
  readonly picture: { readonly id: string; readonly folder: string } | null;
  /** The lines of the message shown. */
  readonly lines: number;
  readonly onParent: (hash: string) => void;
}

export function CommitHeader({ commit, folder, markdown, picture, lines, onParent }: CommitHeaderProps): ReactNode {
  const theme = useTheme();
  const committed = commit.commitDate && commit.commitDate !== commit.authorDate ? ` (committed ${when(commit.commitDate)})` : '';
  const message = commit.body.trim().split('\n');
  const body = message.slice(0, lines).join('\n');
  return (
    <box flexDirection="column" flexShrink={0}>
      <text fg={theme.accent}>{commit.hash}</text>
      <Parents parents={commit.parents} onParent={onParent} />
      <box flexDirection="row" flexShrink={0}>
        {picture ? <Avatar id={picture.id} folder={picture.folder} email={commit.authorEmail} /> : null}
        <text fg={theme.muted}>{plainText(`${commit.authorName} <${commit.authorEmail}> · committer ${commit.committerName}`)}</text>
      </box>
      <text fg={theme.muted}>{`${when(commit.authorDate)}${committed}`}</text>
      <text fg={theme.text}>
        <b>
          <IssueText folder={folder} text={commit.subject} />
        </b>
      </text>
      {body ? <MessageText text={body} markdown={markdown} /> : null}
      {message.length > lines ? <text fg={theme.muted}>… m shows the whole message</text> : null}
    </box>
  );
}
