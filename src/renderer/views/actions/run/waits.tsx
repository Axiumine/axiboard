// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What a run waits for: a fork's approval, a review of its deployments, its concurrency group.
import type * as React from 'react';
import { present } from '../../../../common/present';
import { ACT_ICONS } from './icons';
import { relative } from './format';
import type { Approval, ConcurrencyGroup, PendingDeployment, RunAnswer } from './types';
import type { OnAct } from './on-act';

function ForkBanner({ canWrite, onAct }: Readonly<{ canWrite: boolean; onAct: OnAct }>): React.ReactElement {
  return (
    <div className="act-banner act-banner--action">
      <span>{ACT_ICONS.action(13)} This workflow run needs a maintainer's approval: it comes from a fork of a first-time contributor.</span>
      {canWrite ? (
        <button type="button" className="ws-btn ws-btn--sm ws-btn--primary" data-act="approve-fork" onClick={onAct}>
          Approve and run
        </button>
      ) : null}
    </div>
  );
}

function waitTimerText({ waitTimer, waitTimerStartedAt }: PendingDeployment, now: Date): string {
  if (!waitTimer || !waitTimerStartedAt) return '';
  const ends = Date.parse(waitTimerStartedAt) + waitTimer * 60_000;
  return ends > now.getTime() ? ` · wait timer: deploys ${relative(new Date(ends).toISOString(), now)}` : ' · wait timer done';
}

function PendingItem({ pending, now }: Readonly<{ pending: PendingDeployment; now: Date }>): React.ReactElement {
  const reviewers = (pending.reviewers || []).map((r) => r.name).filter(Boolean);
  return (
    <li>
      <strong>{pending.environment.name}</strong>
      {reviewers.length ? ` · reviewers: ${reviewers.join(', ')}` : ''}
      {waitTimerText(pending, now)}
    </li>
  );
}

function ReviewBox({ pending, now, onAct }: Readonly<{ pending: PendingDeployment[]; now: Date; onAct: OnAct }>): React.ReactElement {
  const canReview = pending.some((p) => p.canApprove);
  return (
    <div className="act-review">
      <div className="act-review-head">
        {ACT_ICONS.waiting(14)}
        <span>{pending.length === 1 ? `${present(pending[0], 'pending deployment').environment.name} needs approval to start deploying changes.` : `${pending.length} environments need approval to start deploying changes.`}</span>
        {canReview ? (
          <button type="button" className="ws-btn ws-btn--sm ws-btn--primary" data-act="review-deployments" onClick={onAct}>
            Review deployments
          </button>
        ) : (
          <span className="act-subtle">You are not one of their reviewers.</span>
        )}
      </div>
      <ul className="act-review-list">
        {pending.map((p, i) => (
          <PendingItem key={i} pending={p} now={now} />
        ))}
      </ul>
    </div>
  );
}

function Approvals({ approvals }: Readonly<{ approvals: Approval[] }>): React.ReactElement {
  return (
    <div className="act-approvals">
      {approvals.map((a, i) => (
        <div key={i}>
          {a.state === 'approved' ? ACT_ICONS.success(12) : ACT_ICONS.failure(12)} <strong>{a.user}</strong> {a.state} {a.environments.join(', ')}
          {a.comment ? `: ${a.comment}` : ''}
        </div>
      ))}
    </div>
  );
}

/** " (position 2 of 3)", when GitHub says where the run stands. */
function positionText(group: ConcurrencyGroup, runId: number): string {
  const members = group.members || [];
  const me = members.find((m) => String(m.runId) === String(runId));
  return me && typeof me.position === 'number' && Number.isFinite(me.position) ? ` (position ${me.position + 1} of ${members.length})` : '';
}

function ConcurrencyBanner({ group, runId }: Readonly<{ group: ConcurrencyGroup; runId: number }>): React.ReactElement {
  return (
    <div className="act-banner act-banner--quiet">
      <span>
        {ACT_ICONS.queued(12)} Waiting in the concurrency group <code>{group.name}</code>
        {positionText(group, runId)}.
      </span>
    </div>
  );
}

export function Waits({ answer, canWrite, now, onAct }: Readonly<{ answer: RunAnswer; canWrite: boolean; now: Date; onAct: OnAct }>): React.ReactElement {
  const run = answer.run;
  const parts: React.ReactElement[] = [];
  if (run.conclusion === 'action_required') parts.push(<ForkBanner key="fork" canWrite={canWrite} onAct={onAct} />);
  const pending = answer.pendingDeployments || [];
  if (pending.length) parts.push(<ReviewBox key="review" pending={pending} now={now} onAct={onAct} />);
  const approvals = answer.approvals || [];
  if (approvals.length) parts.push(<Approvals key="approvals" approvals={approvals} />);
  (answer.concurrency || []).forEach((group, i) => parts.push(<ConcurrencyBanner key={`c${i}`} group={group} runId={run.id} />));
  return <>{parts}</>;
}
