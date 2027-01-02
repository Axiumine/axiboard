// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The diff of one file with the comments on its lines: enter comments the line under the cursor, or the lines picked with
// Shift and the arrows or by a drag, and a comment is written in a field under them. One whose lines are gone, or can no
// longer be told from others like them, stays on top, marked Outdated.
import type { CommentSide, SideDiffs } from '@axiboard/shared/diff-comment-anchor';
import { shownAt, type CommentedDiff } from '@axiboard/shared/diff-comment-list';
import { rangeName } from '@axiboard/shared/diff-comment-words';
import { canCommentLines } from '@axiboard/shared/git-diff-model';
import type { ReactNode } from 'react';
import { useKeys } from '../../ui/hooks';
import { nameText } from '../../ui/plain-text';
import { Message, State } from '../../ui/state';
import { CommentField } from './comment-field';
import { useCommentKeys, type CommentWays } from './comment-keys';
import { CommentRows } from './comment-rows';
import { useCommentState, type CommentState, type OpenAt } from './comment-state';
import { sidesOf, useSides, type ReadAt } from './comments-reads';

export interface CommentPaneProps extends CommentWays {
  readonly at: ReadAt;
  readonly path: string;
  /** What a renamed file was called. */
  readonly from?: string | undefined;
  readonly where: CommentSide;
  readonly focused: boolean;
  readonly open?: OpenAt | undefined;
}

const SIDE_WORDS: Readonly<Record<CommentSide, string>> = { unstaged: 'Unstaged', staged: 'Staged', branch: 'Branch' };

function Written({ state, sides, focused }: Readonly<{ state: CommentState; sides: SideDiffs; focused: boolean }>): ReactNode {
  const comment = state.written;
  if (!comment) return null;
  return <CommentField title={`Comment on ${rangeName(shownAt(comment, sides) ?? comment)}`} value={comment.draft ?? ''} add={comment.text ? 'Save Comment' : 'Add Comment'} onChange={(draft) => state.write(comment, draft)} onAdd={() => state.add(comment)} onCancel={() => state.cancel(comment)} focused={focused} />;
}

function Lines({ target, ...props }: CommentPaneProps & { readonly target: CommentedDiff }): ReactNode {
  const state = useCommentState(props.at.id, target, props.open);
  const reading = props.focused && !state.written;
  const mouse = useCommentKeys(reading, state, target.parsed, props);
  return (
    <box flexDirection="column" flexGrow={1} flexShrink={1} flexBasis={0} minHeight={1}>
      {state.problem ? <Message text={state.problem} tone="warning" /> : null}
      <CommentRows rows={state.rows} chosen={state.chosen} focused={reading} selected={state.cursor.selected} onSelect={state.cursor.select} mouse={mouse} onWidth={state.setWidth} />
      <Written state={state} sides={target.sides} focused={props.focused} />
    </box>
  );
}

/** A binary file, a conflict, a submodule and a side with no change have no lines to comment on. */
function NoLines({ focused, onBack, onList }: Readonly<Pick<CommentPaneProps, 'focused' | 'onBack' | 'onList'>>): ReactNode {
  useKeys(focused, [
    { key: 'escape', label: 'back', run: onBack },
    { key: 'left', label: 'list', run: onList },
  ]);
  return <Message text="This diff takes no comments." />;
}

function Commented({ sides, ...props }: CommentPaneProps & { readonly sides: SideDiffs }): ReactNode {
  const { at, path, from, where } = props;
  const parsed = sides[where];
  if (!parsed || !canCommentLines(parsed)) return <NoLines {...props} />;
  return <Lines {...props} target={{ repo: at.repo, path, from, where, parsed, sides }} />;
}

export function CommentPane(props: CommentPaneProps): ReactNode {
  const { at, path, where } = props;
  const read = useSides(at, [{ path, where }]);
  return (
    <box flexDirection="column" flexGrow={1} flexShrink={1} flexBasis={0} minHeight={1}>
      <Message text={`${nameText(path)} · ${SIDE_WORDS[where]} · comments on lines`} />
      <State of={read}>{(files) => <Commented {...props} sides={sidesOf(files, path)} />}</State>
    </box>
  );
}
