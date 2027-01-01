// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The verdicts of a session's folder, the newest first, each saying whether the branch changed since.
import type { ReactElement } from 'react';
import type { AgentReview } from '../../../common/ipc/agents-review-api';
import { trialTitleOf, VERDICT_TEXT } from '../../../../shared/src/agents-quality-words';
import { SaveAsTrialButton } from './save-as-trial';

/** What was found wrong can be a case: it starts before the reviewed commit. */
function trialOf({ projectId, folder, commit, branch, summary }: AgentReview): Parameters<typeof SaveAsTrialButton>[0]['request'] {
  return { projectId, folder, head: commit, title: trialTitleOf({ summary, branch }) };
}

function Verdict({ review }: Readonly<{ review: AgentReview }>): ReactElement {
  // The words of a verdict passed over say who passed it over: the user, who is its name too.
  const by = review.verdict === 'override' ? '' : ` ${review.profileName}`;
  return (
    <div className="agp-verdict">
      <div>
        <b className={`agp-verdict-${review.verdict}`}>{VERDICT_TEXT[review.verdict]}</b>
        {by} · {review.commit.slice(0, 8)}
        {review.dirty ? ' and uncommitted changes' : ''} · {new Date(review.at).toLocaleString()}
      </div>
      {review.stale ? <div className="agp-ask-note">Outdated: the branch changed since this verdict.</div> : null}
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
