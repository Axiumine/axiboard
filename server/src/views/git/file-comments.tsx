// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Over the diff of a file: its comments in short, those whose lines are gone first. `c` shows them under their lines.
import type { CommentSide } from '@axiboard/shared/diff-comment-anchor';
import { ofFile, placedOn } from '@axiboard/shared/diff-comment-list';
import type { KeptComment } from '@axiboard/shared/diff-comment-store';
import type { ReactNode } from 'react';
import { plainText } from '../../ui/plain-text';
import { useTheme } from '../../ui/theme';
import { headOf } from './comment-model';
import { useComments } from './comments-data';
import { sidesOf, useSides, type ReadAt } from './comments-reads';

/** How many are said before the rest is only counted. */
const SHOWN = 3;

interface Asked {
  readonly at: ReadAt;
  readonly path: string;
  /** What a renamed file was called. */
  readonly from?: string | undefined;
  readonly where: CommentSide;
}

function Lines({ at, path, from, where, mine }: Asked & { readonly mine: readonly KeptComment[] }): ReactNode {
  const theme = useTheme();
  const read = useSides(at, [{ path, where }]);
  const { under, outdated } = placedOn(mine, { repo: at.repo, path, from, where, sides: sidesOf(read.data, path) });
  const all = [...outdated.map((comment) => ({ comment, place: null })), ...[...under.values()].flat().map(({ comment, at: place }) => ({ comment, place }))];
  return (
    <box flexDirection="column" flexShrink={0} paddingLeft={1} paddingRight={1}>
      {all.slice(0, SHOWN).map(({ comment, place }) => (
        <text key={comment.id} wrapMode="none" truncate fg={place ? theme.accent : theme.warning}>
          {`▎ ${headOf(comment, place)}: ${plainText(comment.draft ?? comment.text).replaceAll('\n', ' ')}`}
        </text>
      ))}
      {all.length > SHOWN ? <text fg={theme.muted}>{`▎ and ${all.length - SHOWN} more`}</text> : null}
    </box>
  );
}

/** Nothing of the file is read for one with no comment. */
export function FileComments({ at, path, from, where }: Asked): ReactNode {
  const { kept } = useComments(at.id);
  const mine = ofFile(kept, { repo: at.repo, path, from, where });
  return mine.length ? <Lines at={at} path={path} from={from} where={where} mine={mine} /> : null;
}
