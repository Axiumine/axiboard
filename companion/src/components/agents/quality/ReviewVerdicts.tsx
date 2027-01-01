// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The verdicts of a session's folder, the newest first, each saying whether the branch changed since.
import { Text } from 'react-native';

import { SaveAsTrialButton } from '@/components/agents/away/SaveAsTrialButton';
import { colors } from '@/theme';
import { trialTitleOf, VERDICT_TEXT } from '@axiboard/shared/agents-quality-words';
import type { AgentReview } from '@axiboard/shared/remote/dto-agents-review';
import { Card, styles } from './parts';

export const VERDICT_COLORS: Record<AgentReview['verdict'], string> = { pass: colors.running, issues: colors.danger, 'cannot-check': colors.attention, override: colors.textDim };

function Verdict({ review }: { review: AgentReview }) {
  const { projectId, folder, commit, verdict, summary } = review;
  // The words of a verdict passed over say who passed it over: the user, who is its name too.
  const by = verdict === 'override' ? '' : ` ${review.profileName}`;
  return (
    <Card>
      <Text style={styles.text}>
        <Text style={[styles.title, { color: VERDICT_COLORS[verdict] }]}>{VERDICT_TEXT[verdict]}</Text>
        {by} · {commit.slice(0, 8)}
        {review.dirty ? ' and uncommitted changes' : ''} · {new Date(review.at).toLocaleString()}
      </Text>
      {review.stale ? <Text style={styles.warn}>Outdated: the branch changed since this verdict.</Text> : null}
      {summary ? (
        <Text style={styles.text} selectable>
          {summary}
        </Text>
      ) : null}
      {review.findings.map((finding, at) => (
        <Text key={at} style={styles.text} selectable>
          <Text style={styles.title}>{finding.severity}</Text> <Text style={styles.mono}>{finding.line ? `${finding.file}:${finding.line}` : finding.file}</Text> {finding.text}
        </Text>
      ))}
      {verdict === 'issues' ? <SaveAsTrialButton request={{ projectId, folder, head: commit, title: trialTitleOf(review) }} /> : null}
    </Card>
  );
}

export const ReviewVerdicts = ({ reviews }: { reviews: readonly AgentReview[] }) => reviews.map((review) => <Verdict key={review.id} review={review} />);
