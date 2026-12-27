// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The box at the foot of an issue's page, as GitLab's: a comment (Write and Preview), and, with it, closing the issue
// or reopening it.
import type { ReactElement } from 'react';
import { PrEditor } from '../../pull-requests/pr-editor';
import type { EditorButton } from '../../pull-requests/pr-editor';
import { comment } from './issue-actions';
import type { IssueCtx } from './issue-actions';
import { previewer } from './markdown';

type Then = 'close' | 'reopen';

const THEN: Record<string, Then> = { close: 'close', reopen: 'reopen' };

function buttonsOf({ head }: IssueCtx): EditorButton[] {
  const buttons: EditorButton[] = [];
  if (head.state === 'OPEN' && head.can.close) buttons.push({ act: 'close', label: 'Close issue' });
  if (head.state === 'CLOSED' && head.can.reopen) buttons.push({ act: 'reopen', label: 'Reopen issue' });
  return [...buttons, { act: 'comment', label: 'Comment', primary: true }];
}

export function Composer({ ctx }: Readonly<{ ctx: IssueCtx }>): ReactElement {
  const key = `composer:${ctx.number}`;
  const { drafts } = ctx.detail;
  if (!ctx.head.can.comment) {
    return <div className="pr-muted iss-locked">{ctx.head.locked ? "This discussion is locked: only the project's members can comment." : 'Sign in to GitLab to comment.'}</div>;
  }
  return (
    <div className="pr-composer">
      {ctx.head.locked ? <div className="pr-muted iss-locked">This discussion is locked: only the project's members can comment.</div> : null}
      <PrEditor
        editorKey={key}
        drafts={drafts}
        placeholder="Leave a comment"
        buttons={buttonsOf(ctx)}
        preview={previewer(ctx.target)}
        onAction={async (act, text, ui) => {
          const answer = await comment(ctx, text, THEN[act] ?? null);
          if (!answer.ok) {
            ui.setError(answer.error || 'GitLab did not take the change.');
            return;
          }
          ui.clear();
          drafts.set(key, '');
        }}
      />
    </div>
  );
}
