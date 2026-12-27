// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What stands between a merge request and its merge, and what to do about it, as GitLab's page has it: its state, its
// pipeline, its approvals, its open threads and conflicts, and the buttons: approve, mark ready, rebase, close,
// reopen and merge (squashing, taking the source branch away, or waiting for the pipeline).
import { useState } from 'react';
import type { ReactElement } from 'react';
import { approve, canApprove, close, merge, rebase, reopen, toggleDraft, unapprove } from './mr-actions';
import type { MrCtx } from './mr-actions';
import { pipelineWords } from './parts';
import type { Kind } from './parts';
import type { Answer, Approvals, Mergeability, MrHead } from './model';

type Row = { kind: 'ok' | 'wait' | 'fail'; text: string };

const PIPELINE_ROW: Record<Kind, Row['kind']> = { ok: 'ok', wait: 'wait', fail: 'fail', none: 'wait' };
const MERGE_ROW: Record<Mergeability['tone'], Row['kind']> = { ok: 'ok', blocked: 'fail', wait: 'wait', none: 'wait' };

const plural = (count: number, noun: string): string => `${count} ${noun}${count === 1 ? '' : 's'}`;

function approvalRows(approvals: Approvals | null): Row[] {
  const rows: Row[] = [];
  if (approvals?.approvedBy.length) rows.push({ kind: 'ok', text: `Approved by ${approvals.approvedBy.map((person) => person.username).join(', ')}` });
  if (approvals && !approvals.approved && approvals.left > 0) rows.push({ kind: 'wait', text: `${plural(approvals.left, 'approval')} left of ${approvals.required}` });
  return rows;
}

/** What is known of the branch of an open merge request: its threads, its distance from the target, a rebase, an error. */
function branchRows(head: MrHead): Row[] {
  const rows: Row[] = [];
  if (head.state === 'opened' && !head.blockingDiscussionsResolved) rows.push({ kind: 'wait', text: 'Some threads are not resolved' });
  if (head.state === 'opened' && head.divergedCommits > 0) rows.push({ kind: 'wait', text: `The target branch is ${plural(head.divergedCommits, 'commit')} ahead` });
  if (head.rebaseInProgress) rows.push({ kind: 'wait', text: 'The branch is being rebased' });
  if (head.mergeError) rows.push({ kind: 'fail', text: head.mergeError });
  return rows;
}

/** The lines of what is known: the merge status, the pipeline, the approvals, the threads, the branch. */
export function statusRows(ctx: MrCtx): Row[] {
  const { head, detail } = ctx;
  const { mergeability } = head;
  const rows: Row[] = [];
  if (head.state === 'opened' && mergeability.text) rows.push({ kind: MERGE_ROW[mergeability.tone], text: mergeability.text });
  if (head.pipeline) {
    const { kind, words } = pipelineWords(head.pipeline.status);
    rows.push({ kind: PIPELINE_ROW[kind], text: `Pipeline ${words}` });
  }
  return [...rows, ...approvalRows(detail.approvals), ...branchRows(head)];
}

/** After a merge: who merged it, and when; after a close: who closed it. */
function endLine(head: MrHead): string {
  const merged = head.state === 'merged';
  const who = merged ? head.mergedBy : head.closedBy;
  return `${merged ? 'Merged' : 'Closed'}${who ? ' by ' + who.username : ''}.`;
}

function Run({ children, ...props }: Readonly<{ children: string; onRun: () => Promise<Answer | null>; primary?: boolean; disabled?: boolean; title?: string; id: string }>): ReactElement {
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const go = async (): Promise<void> => {
    setBusy(true);
    setError('');
    const answer = await props.onRun();
    setBusy(false);
    if (answer && !answer.ok) setError(answer.error || 'GitLab did not take the change.');
  };
  return (
    <span className="pr-merge-wrap">
      <button
        type="button"
        id={props.id}
        className={`ws-btn ws-btn--sm${props.primary ? ' ws-btn--primary pr-merge-btn' : ''}`}
        disabled={busy || props.disabled}
        title={props.title || undefined}
        onClick={() => {
          void go();
        }}
      >
        {children}
      </button>
      {error ? (
        <span className="pr-editor-error-inline" role="alert">
          {error}
        </span>
      ) : null}
    </span>
  );
}

function MergeControls({ ctx }: Readonly<{ ctx: MrCtx }>): ReactElement {
  const { head } = ctx;
  const [squash, setSquash] = useState(head.squash);
  const [remove, setRemove] = useState(head.removeSourceBranch);
  const waiting = head.mergeability.code === 'ci_still_running';
  const blocked = head.mergeability.tone === 'blocked' && !waiting;
  const refusal = head.canMerge ? '' : 'Your account may not merge here';
  const reason = blocked ? head.mergeability.text : refusal;
  return (
    <div className="pr-status-update">
      <label>
        <input type="checkbox" checked={squash} onChange={(event) => setSquash(event.target.checked)} />
        {' Squash commits'}
      </label>
      <label>
        <input type="checkbox" checked={remove} onChange={(event) => setRemove(event.target.checked)} />
        {' Delete the source branch'}
      </label>
      <Run id="mr-merge" primary disabled={blocked || head.draft || !head.canMerge} title={reason} onRun={() => merge(ctx, { squash, removeSourceBranch: remove, whenPipelineSucceeds: waiting })}>
        {waiting ? 'Merge when the pipeline succeeds' : 'Merge'}
      </Run>
    </div>
  );
}

function OpenButtons({ ctx }: Readonly<{ ctx: MrCtx }>): ReactElement {
  const { head, detail } = ctx;
  const approvals = detail.approvals;
  return (
    <div className="pr-status-update">
      {canApprove(head, approvals) ? (
        <Run id="mr-approve" onRun={() => approve(ctx)}>
          Approve
        </Run>
      ) : null}
      {approvals?.userHasApproved ? (
        <Run id="mr-unapprove" onRun={() => unapprove(ctx)}>
          Revoke approval
        </Run>
      ) : null}
      <Run id="mr-draft" onRun={() => toggleDraft(ctx)}>
        {head.draft ? 'Mark as ready' : 'Mark as draft'}
      </Run>
      {head.divergedCommits > 0 || head.mergeability.code === 'need_rebase' ? (
        <Run id="mr-rebase" disabled={head.rebaseInProgress} onRun={() => rebase(ctx)}>
          Rebase
        </Run>
      ) : null}
      <Run id="mr-close" onRun={() => close(ctx)}>
        Close merge request
      </Run>
    </div>
  );
}

export function MergeBox({ ctx }: Readonly<{ ctx: MrCtx }>): ReactElement {
  const { head } = ctx;
  const open = head.state === 'opened';
  return (
    <div className="pr-status" data-state={head.state}>
      {open ? null : (
        <div className="pr-status-row">
          <span className={`pr-dot pr-dot--${head.state === 'merged' ? 'ok' : 'muted'}`} />
          <span>{endLine(head)}</span>
        </div>
      )}
      {statusRows(ctx).map((row) => (
        <div key={row.text} className={`pr-status-row pr-status-row--${row.kind}`}>
          <span className={`pr-dot pr-dot--${row.kind}`} />
          <span>{row.text}</span>
        </div>
      ))}
      {open ? (
        <>
          <OpenButtons ctx={ctx} />
          <MergeControls ctx={ctx} />
        </>
      ) : null}
      {head.state === 'closed' ? (
        <div className="pr-status-update">
          <Run id="mr-reopen" onRun={() => reopen(ctx)}>
            Reopen merge request
          </Run>
        </div>
      ) : null}
    </div>
  );
}
