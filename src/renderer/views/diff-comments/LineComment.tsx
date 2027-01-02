// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A comment as the diff shows it, under its lines: the field it is written in, or the card it is read on.
import { useLayoutEffect, useRef } from 'react';
import type { KeyboardEvent, ReactElement } from 'react';
import { COMMENT_MAX } from '../../../common/diff-comments';
import { present } from '../../../common/present';
import { capitalized, rangeName } from './comment-words';
import type { KeptComment } from './comments-store';
import type { LineComments } from './use-line-comments';

interface Props {
  comment: KeptComment;
  comments: LineComments;
  isOutdated?: boolean;
}

/** Said in words, not by a colour alone. */
export function CommentMarks({ comment, isOutdated }: Readonly<{ comment: KeptComment; isOutdated: boolean }>): ReactElement {
  return (
    <>
      {isOutdated ? <span className="git-comment-mark is-outdated">Outdated</span> : null}
      {comment.put ? <span className="git-comment-mark">In the prompt of “{comment.put.title}”</span> : null}
    </>
  );
}

/** The lines a comment is on: in the diff they are right above it, unless they are gone. */
export function CommentCode({ comment: { code, more } }: Readonly<{ comment: KeptComment }>): ReactElement {
  return (
    <pre className="git-comment-code">
      {code}
      {more ? `\n… ${more} more` : ''}
    </pre>
  );
}

/** The id of a part of a comment: it stays the same when the page is drawn again, which gives the focus back by it. */
const idOf = ({ id }: KeptComment, part: string): string => `git-comment-${id}-${part}`;

/** Where the caret is in the field being written in, for when that field is drawn again. */
let caret: { id: string; start: number; end: number } | null = null;

function placeCaret(field: HTMLTextAreaElement, id: string): void {
  const { start, end } = caret?.id === id ? caret : { start: field.value.length, end: field.value.length };
  field.setSelectionRange(start, end);
}

function Field({ comment, comments }: Readonly<Props>): ReactElement {
  const { draft = '', text } = comment;
  const field = useRef<HTMLTextAreaElement>(null);
  useLayoutEffect(() => placeCaret(present(field.current, 'field of the comment'), comment.id), [comment.id]);
  const end = (act: (one: KeptComment) => void): void => {
    caret = null;
    act(comment);
  };
  const onKeyDown = (event: KeyboardEvent): void => {
    if (event.nativeEvent.isComposing) return;
    if (event.key === 'Escape') end(comments.cancel);
    else if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) end(comments.add);
    else return;
    // Esc would close what the diff is in, too.
    event.preventDefault();
    event.stopPropagation();
  };
  return (
    <>
      <textarea
        ref={field}
        id={idOf(comment, 'field')}
        className="git-comment-field"
        rows={3}
        maxLength={COMMENT_MAX}
        aria-label={`Comment on ${rangeName(comment)}`}
        placeholder="What should change here?"
        value={draft}
        onChange={(event) => comments.write(comment, event.target.value)}
        onKeyDown={onKeyDown}
        onSelect={({ currentTarget: { selectionStart, selectionEnd } }) => {
          caret = { id: comment.id, start: selectionStart, end: selectionEnd };
        }}
      />
      <div className="git-comment-acts">
        <button type="button" id={idOf(comment, 'add')} className="ws-ghost ws-ghost--sm git-comment-add" title="Cmd/Ctrl+Enter" disabled={!draft.trim()} onClick={() => end(comments.add)}>
          {text ? 'Save Comment' : 'Add Comment'}
        </button>
        <button type="button" id={idOf(comment, 'cancel')} className="ws-ghost ws-ghost--sm" title="Esc" onClick={() => end(comments.cancel)}>
          Cancel
        </button>
      </div>
    </>
  );
}

function Card({ comment, comments }: Readonly<Props>): ReactElement {
  return (
    <>
      <div className="git-comment-text">{comment.text}</div>
      <div className="git-comment-acts">
        <button type="button" id={idOf(comment, 'edit')} className="ws-ghost ws-ghost--sm git-comment-edit" onClick={() => comments.edit(comment)}>
          Edit
        </button>
        <button type="button" id={idOf(comment, 'remove')} className="ws-ghost ws-ghost--sm git-comment-remove" onClick={() => comments.remove(comment)}>
          Remove
        </button>
      </div>
    </>
  );
}

export function LineComment({ comment, comments, isOutdated = false }: Readonly<Props>): ReactElement {
  const name = rangeName(comment);
  const Body = comment.draft === undefined ? Card : Field;
  return (
    <div className="git-comment" role="group" aria-label={`Comment on ${name}`} data-comment={comment.id}>
      <div className="git-comment-head">
        <span>{capitalized(name)}</span>
        <CommentMarks comment={comment} isOutdated={isOutdated} />
      </div>
      {isOutdated ? <CommentCode comment={comment} /> : null}
      <Body comment={comment} comments={comments} />
    </div>
  );
}

/** Over the diff: what keeps the comments from being saved, and those whose lines are gone. */
export function LooseComments({ comments }: Readonly<{ comments: LineComments }>): ReactElement {
  return (
    <>
      {comments.problem ? (
        <div className="git-diff-note is-warning git-comments-problem" role="alert">
          {comments.problem}
        </div>
      ) : null}
      {comments.outdated.length ? (
        <div className="git-comments-outdated">
          {comments.outdated.map((one) => (
            <LineComment key={one.id} comment={one} comments={comments} isOutdated />
          ))}
        </div>
      ) : null}
    </>
  );
}
