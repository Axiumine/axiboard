// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The verdicts of a session's folder, the newest first, each saying whether the branch changed since.
import type { ReactElement } from 'react';
import type { AgentReview } from '../../../common/ipc/agents-review-api';
import { SaveAsTrialButton } from './save-as-trial';

export const VERDICT_TEXT: Record<AgentReview['verdict'], string> = { pass: 'pass', issues: 'issues', 'cannot-check': 'cannot check', override: 'passed over by you' };

export const outdatedNote = (review: AgentReview): string => (review.stale ? 'Outdated: the branch changed since this verdict.' : '');

/** What was found wrong can be a case: it starts before the reviewed commit. */
function trialOf({ projectId, folder, commit, branch, summary }: AgentReview): Parameters<typeof SaveAsTrialButton>[0]['request'] {
  return { projectId, folder, head: commit, title: summary.split('\n')[0]?.slice(0, 200) || `Work on ${branch}` };
}

function Verdict({ review }: Readonly<{ review: AgentReview }>): ReactElement {
  return (
    <div className="agp-verdict">
      <div>
        <b className={`agp-verdict-${review.verdict}`}>{VERDICT_TEXT[review.verdict]}</b> {review.profileName} · {review.commit.slice(0, 8)}
        {review.dirty ? ' and uncommitted changes' : ''} · {new Date(review.at).toLocaleString()}
      </div>
      {review.stale ? <div className="agp-ask-note">{outdatedNote(review)}</div> : null}
      {review.summary ? <p>{review.summary}</p> : null}
      <ul>
        {review.findings.map((finding) => (
          <li key={`${finding.file}:${finding.line ?? 0}:${finding.text}`}>
            <b>{finding.severity}</b> <code>{finding.line ? `${finding.file}:${finding.line}` : finding.file}</code> {finding.text}
          </li>
        ))}
      </ul>
      {review.verdict === 'issues' ? <SaveAsTrialButton request={trialOf(review)} /> : null}
    </div>
  );
}

export function ReviewVerdicts({ reviews }: Readonly<{ reviews: readonly AgentReview[] }>): ReactElement {
  return (
    <div className="agp-verdicts">
      {reviews.map((review) => (
        <Verdict key={review.id} review={review} />
      ))}
    </div>
  );
}
