// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The overview of a merge request's page: its description, what stands between it and its merge, the timeline, the box to
// comment in (with closing or reopening at the same time), and the sidebar.
import type { ReactElement } from 'react';
import { conflictItem, conflictPrompt } from '../../pull-requests/conflict-model';
import { PullConflicts } from '../../pull-requests/conflicts';
import { PullOverlap } from '../../pull-requests/overlap';
import { PrEditor } from '../../pull-requests/pr-editor';
import type { EditorButton } from '../../pull-requests/pr-editor';
import { pageDeps } from '../page-deps';
import { previewer, webOf } from './markdown';
import { MergeBox } from './MergeBox';
import { comment } from './mr-actions';
import { MR_FILE } from './model';
import type { MrCtx } from './mr-actions';
import { NoteCard, cardOfDescription } from './NoteCard';
import { Sidebar } from './Sidebar';
import { Timeline } from './Timeline';

type Then = 'close' | 'reopen';

const THEN: Record<string, Then> = { close: 'close', reopen: 'reopen' };

function buttonsOf({ head }: MrCtx): EditorButton[] {
  const buttons: EditorButton[] = [];
  if (head.state === 'opened') buttons.push({ act: 'close', label: 'Close merge request' });
  if (head.state === 'closed') buttons.push({ act: 'reopen', label: 'Reopen merge request' });
  return [...buttons, { act: 'comment', label: 'Comment', primary: true }];
}

function Composer({ ctx }: Readonly<{ ctx: MrCtx }>): ReactElement {
  const key = `composer:${ctx.iid}`;
  const { drafts } = ctx.detail;
  return (
    <div className="pr-composer">
      <PrEditor
        editorKey={key}
        drafts={drafts}
        placeholder="Leave a comment"
        buttons={buttonsOf(ctx)}
        preview={previewer(webOf(ctx.ctl.target))}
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

/** The conflicts of an open merge request that has some, with the session that may resolve them. */
function ConflictsOf({ ctx: { ctl, iid, head } }: Readonly<{ ctx: MrCtx }>): ReactElement | null {
  if (head.state !== 'opened' || !head.hasConflicts) return null;
  const { host, path } = ctl.target;
  const request = { forge: 'gitlab' as const, number: iid, project: `${host} ${path}`, branch: head.sourceBranch, base: head.targetBranch, repoPath: ctl.path };
  const start = (files: string[], anchor: Element): void => {
    pageDeps.startMenu(ctl.project, MR_FILE, { itemText: conflictItem(request), prompt: conflictPrompt(request, files) }, anchor);
  };
  return <PullConflicts projectId={ctl.project.id} folder={ctl.path} head={head.sha} branch={request.branch} start={start} ask={{ forge: 'gitlab', remote: ctl.remote, number: iid, base: request.base }} />;
}

export function Overview({ ctx }: Readonly<{ ctx: MrCtx }>): ReactElement {
  const { detail } = ctx;
  return (
    <div className="pr-conv">
      <div className="pr-conv-main">
        <NoteCard ctx={ctx} card={cardOfDescription(ctx.head, detail.me)} />
        {ctx.head.state === 'opened' ? <PullOverlap projectId={ctx.ctl.project.id} folder={ctx.ctl.path} ask={{ forge: 'gitlab', remote: ctx.ctl.remote, number: ctx.iid }} /> : null}
        <MergeBox ctx={ctx} />
        <ConflictsOf ctx={ctx} />
        <Timeline ctx={ctx} />
        {detail.timelineError ? <div className="pr-muted is-error">{`The discussions could not be read: ${detail.timelineError}`}</div> : null}
        {detail.truncated ? (
          <div className="pr-muted">
            {'Only the first discussions are shown. '}
            <button
              type="button"
              className="pr-link-btn"
              onClick={() => {
                void window.api.openExternal(ctx.head.url);
              }}
            >
              Open the rest on GitLab
            </button>
          </div>
        ) : null}
        <Composer ctx={ctx} />
      </div>
      <Sidebar ctx={ctx} />
    </div>
  );
}
