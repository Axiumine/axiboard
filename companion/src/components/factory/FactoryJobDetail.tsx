// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { openInAppBrowser } from '@/components/pulls/PullRequestWebPage';
import { detailOf, detailRequest } from '@/factory/job-model';
import { useOpenSession } from '@/projects/open-session';
import { useCapability } from '@/store/connection';
import { colors, spacing } from '@/theme';
import type { FactoryJobDto } from '@axiboard/shared/remote/dto-factory';
import { Section } from '../project/Section';
import { FactoryButton } from './FactoryButton';
import { FactoryJobFiles } from './FactoryJobFiles';
import { FactoryJobLog } from './FactoryJobLog';
import { FactoryJobMerge } from './FactoryJobMerge';
import { useJobWords } from './FactoryJobWords';

/**
 * One job on a screen of its own, as the desktop's panel of a job: where it is, what ran each stage, what the user can do to it,
 * its live log while a stage runs, and its files. "‹ Jobs" goes back to the list. `watching` is false while the tab is behind another.
 */
export function FactoryJobDetail({ projectId, job, messages, watching, onBack }: { projectId: string; job: FactoryJobDto; messages: boolean; watching: boolean; onBack: () => void }) {
  const detail = detailOf(job, messages);
  const openSession = useOpenSession();
  // A computer older than the files of a job has neither its live log nor its files to show.
  const files = useCapability('read-factory-job-file');
  const { ask, busy, send, element } = useJobWords(projectId, 'detail');
  return (
    <View>
      <Pressable onPress={onBack} style={styles.back} accessibilityRole="button" accessibilityLabel="Back to the jobs">
        <Text style={styles.backText}>‹ Jobs</Text>
      </Pressable>
      <Section title={detail.title}>
        {detail.rejected === null ? null : <Text style={styles.rejected}>{detail.rejected}</Text>}
        {detail.facts.map((fact) => (
          <View key={fact.label} style={styles.fact}>
            <Text style={styles.label}>{fact.label}</Text>
            {fact.url ? (
              <Pressable onPress={() => openInAppBrowser(fact.url ?? '')} accessibilityRole="link">
                <Text style={[styles.value, styles.link]}>{fact.value}</Text>
              </Pressable>
            ) : (
              <Text style={styles.value} selectable>
                {fact.value}
              </Text>
            )}
          </View>
        ))}
      </Section>
      {detail.runs.length ? (
        <Section title="Runs">
          {detail.runs.map((run) => (
            <View key={run.key} style={styles.run}>
              <Text style={styles.runStage}>
                {run.stage} · {run.provider}
              </Text>
              <Text style={styles.label}>
                {run.model} · {run.cost}
              </Text>
            </View>
          ))}
        </Section>
      ) : null}
      {detail.merge ? (
        <Section title="Merge">
          <FactoryJobMerge hint={detail.merge} />
        </Section>
      ) : null}
      <Section title="Actions">
        <View style={styles.actions}>
          {detail.buttons.map((button) => (
            <FactoryButton
              key={button.action}
              label={button.label}
              disabled={busy}
              danger={button.action === 'reject'}
              onPress={() => {
                const request = detailRequest(job, button.action);
                if (request) void send(request);
                else if (button.mode) ask(job, button.mode);
              }}
            />
          ))}
          {detail.sessionId === null ? null : <FactoryButton label="Open session" onPress={() => openSession(detail.sessionId ?? '')} />}
        </View>
        {detail.builtOn === null ? null : <Text style={styles.label}>{detail.builtOn}</Text>}
      </Section>
      {files ? <FactoryJobLog projectId={projectId} job={job} watching={watching} /> : null}
      {files ? <FactoryJobFiles projectId={projectId} job={job} /> : null}
      {element}
    </View>
  );
}

const styles = StyleSheet.create({
  back: { paddingHorizontal: spacing.lg, paddingVertical: spacing.md },
  backText: { color: colors.accent, fontSize: 15 },
  rejected: { color: colors.attention, fontSize: 13, marginBottom: spacing.xs },
  fact: { flexDirection: 'row', justifyContent: 'space-between', gap: spacing.md, paddingVertical: 3 },
  label: { color: colors.textFaint, fontSize: 12 },
  value: { color: colors.text, fontSize: 13, flexShrink: 1, textAlign: 'right' },
  link: { color: colors.accent },
  run: { paddingVertical: 3 },
  // Both lines of a run start at the left, under each other: a run is not a fact, whose value is at the right.
  runStage: { color: colors.text, fontSize: 13 },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
});
