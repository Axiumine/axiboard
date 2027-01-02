// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The line over the Changes of a Git repository: "Uncommitted | Branch", which one is on in brackets, the repository
// where there are several, and how many comments it has.
import type { ReactNode } from 'react';
import { nameText } from '../../ui/plain-text';
import { useTheme } from '../../ui/theme';

export interface ScopeBarProps {
  /** Which of the two is on; none where there is no choice, as in Mercurial. */
  readonly isBranch: boolean | undefined;
  /** Said where the project has several repositories. */
  readonly repo: string | undefined;
  readonly comments: number;
  readonly onScope: (isBranch: boolean) => void;
  readonly onComments: () => void;
}

function Scope({ isOn, label, onPress }: Readonly<{ isOn: boolean; label: string; onPress: () => void }>): ReactNode {
  const theme = useTheme();
  return (
    <box flexShrink={0} onMouseDown={onPress}>
      <text selectable={false} fg={isOn ? theme.accent : theme.muted}>
        {isOn ? `[${label}]` : ` ${label} `}
      </text>
    </box>
  );
}

export function ScopeBar({ isBranch, repo, comments, onScope, onComments }: ScopeBarProps): ReactNode {
  const theme = useTheme();
  return (
    <box flexDirection="row" flexShrink={0} height={1} paddingLeft={1} paddingRight={1}>
      {isBranch === undefined ? null : (
        <>
          <Scope isOn={!isBranch} label="Uncommitted" onPress={() => onScope(false)} />
          <Scope isOn={isBranch} label="Branch" onPress={() => onScope(true)} />
        </>
      )}
      <box flexGrow={1} flexShrink={1} flexBasis={0} paddingLeft={1}>
        <text wrapMode="none" truncate fg={theme.muted}>
          {nameText(repo ?? '')}
        </text>
      </box>
      {comments ? (
        <box flexShrink={0} onMouseDown={onComments}>
          <text selectable={false} fg={theme.info}>{`Comments (${comments})`}</text>
        </box>
      ) : null}
    </box>
  );
}
