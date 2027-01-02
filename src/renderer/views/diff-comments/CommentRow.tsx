// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// One comment in the list of them: whether it goes, its lines, its words, and what can be done with it from here.
import type { ReactElement } from 'react';
import { unfinished, type Listed } from '../../../../shared/src/diff-comment-list';
import type { CommentSide } from './anchor';
import { capitalized, rangeName } from './comment-words';
import { CommentCode, CommentMarks } from './LineComment';

interface Props {
  listed: Listed;
  isChosen: boolean;
  onChoose: (isChosen: boolean) => void;
  onAdd: (text: string) => void;
  onShow: (side: CommentSide) => void;
  onRemove: () => void;
}

export function CommentRow({ listed: { comment, at }, isChosen, onChoose, onAdd, onShow, onRemove }: Readonly<Props>): ReactElement {
  const { text, draft } = comment;
  const note = unfinished(text, draft);
  const written = draft?.trim();
  // Its buttons are called alike in every row: this tells whose they are.
  const head = `git-comments-row-${comment.id}`;
  return (
    <li className="git-comments-row">
      <label id={head} className="git-comment-head">
        <input type="checkbox" checked={isChosen} disabled={!text} onChange={(event) => onChoose(event.target.checked)} />
        <span>{capitalized(rangeName(at ?? comment))}</span>
        {comment.where === 'branch' ? <span className="git-comment-mark">Branch</span> : null}
        {note ? <span className="git-comment-mark is-outdated">{note}</span> : null}
        <CommentMarks comment={comment} isOutdated={at === null} />
      </label>
      <CommentCode comment={comment} />
      <div className="git-comment-text">{text || draft}</div>
      <div className="git-comment-acts">
        {note ? (
          <button type="button" className="ws-ghost ws-ghost--sm" aria-describedby={head} disabled={!written} onClick={() => written && onAdd(written)}>
            {text ? 'Save Comment' : 'Add Comment'}
          </button>
        ) : null}
        {at ? (
          <button type="button" className="ws-ghost ws-ghost--sm" aria-describedby={head} onClick={() => onShow(at.side)}>
            Show
          </button>
        ) : null}
        <button type="button" className="ws-ghost ws-ghost--sm" aria-describedby={head} onClick={onRemove}>
          Remove
        </button>
      </div>
    </li>
  );
}
