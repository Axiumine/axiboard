// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The box at the foot of an issue's page, as GitHub's: a comment (Write and Preview), and, with it, closing the
// issue as completed or as not planned, or reopening it.
import type { ReactElement } from 'react';
import { PrEditor } from '../pull-requests/pr-editor';
import type { EditorButton } from '../pull-requests/pr-editor';
import { previewer } from './api';
import { comment } from './issue-actions';
import type { IssueCtx } from './issue-actions';

type Then = 'close' | 'not-planned' | 'reopen';

const THEN: Record<string, Then> = { close: 'close', 'close-np': 'not-planned', reopen: 'reopen' };

function buttonsOf({ head }: IssueCtx): EditorButton[] {
  const buttons: EditorButton[] = [];
  if (head.state === 'OPEN' && head.can.close) buttons.push({ act: 'close', label: 'Close issue' }, { act: 'close-np', label: 'Close as not planned' });
  if (head.state === 'CLOSED' && head.can.reopen) buttons.push({ act: 'reopen', label: 'Reopen issue' });
  return [...buttons, { act: 'comment', label: 'Comment', primary: true }];
}

/** A locked conversation takes comments from those who may write only. */
export function lockedWords(head: IssueCtx['head']): string {
  const why = head.lockReason ? ` as ${head.lockReason}` : '';
  return `This conversation is locked${why}: only collaborators can comment.`;
}

export function Composer({ ctx }: Readonly<{ ctx: IssueCtx }>): ReactElement {
  const key = `composer:${ctx.number}`;
  const { drafts } = ctx.detail;
  if (ctx.head.locked && !ctx.head.can.write) return <div className="pr-muted iss-locked">{lockedWords(ctx.head)}</div>;
  return (
    <div className="pr-composer">
      {ctx.head.locked ? <div className="pr-muted iss-locked">{lockedWords(ctx.head)}</div> : null}
      <PrEditor
        editorKey={key}
        drafts={drafts}
        placeholder="Leave a comment"
        buttons={buttonsOf(ctx)}
        preview={previewer(ctx.ctl.project.id, ctx.path, ctx.ctl.repoData(ctx.path).remote)}
        onAction={async (act, text, ui) => {
          const answer = await comment(ctx, text, THEN[act] ?? null);
          if (!answer.ok) {
            ui.setError(answer.error || 'GitHub did not take the change.');
            return;
          }
          ui.clear();
          drafts.set(key, '');
        }}
      />
    </div>
  );
}
