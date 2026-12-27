// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { ChatMarkdown } from '@/components/chat/ChatMarkdown';
import { openInAppBrowser } from '@/components/pulls/PullRequestWebPage';
import { buttonRequest, jobLabel, type InboxRow, type JobRow } from '@/factory/jobs-model';
import { fileView } from '@/factory/job-model';
import { useJobFile } from '@/factory/work-queries';
import { useAreaWidth } from '@/layout/size';
import { useCapability } from '@/store/connection';
import { colors, spacing } from '@/theme';
import { OPEN_LABEL, SPEC_LABELS, specToggleLabel, type ComposerMode } from '@axiboard/shared/factory-job-actions';
import type { FactoryJobDto, FactoryRemoteAction } from '@axiboard/shared/remote/dto-factory';
import { FactoryButton } from './FactoryButton';
import { FactoryJobMerge } from './FactoryJobMerge';

const TONES: Readonly<Record<string, string>> = { pass: colors.running, fail: colors.danger, changes: colors.attention, pending: colors.textFaint };

/** The spec of a job that waits for its approval: closed until the user asks for it, here or in the Overview (`isAsked`); its words are the desktop's. */
function SpecPreview({ projectId, job, isAsked }: { projectId: string; job: FactoryJobDto; isAsked: boolean }) {
  const [open, setOpen] = useState(isAsked);
  const [wasAsked, setWasAsked] = useState(isAsked);
  if (isAsked !== wasAsked) {
    setWasAsked(isAsked);
    if (isAsked) setOpen(true);
  }
  const width = useAreaWidth() - spacing.lg * 2;
  const answer = useJobFile(projectId, job.id, open ? 'spec.md' : null, job.updatedAt);
  const view = open ? fileView('spec.md', answer, SPEC_LABELS.missing) : null;
  return (
    <View style={styles.spec}>
      <Pressable onPress={() => setOpen(!open)} accessibilityRole="button" accessibilityState={{ expanded: open }}>
        <Text style={styles.link}>{specToggleLabel(open)}</Text>
      </Pressable>
      {view?.kind === 'note' ? <Text style={[styles.note, view.error && styles.error]}>{view.text}</Text> : null}
      {view?.kind === 'text' ? (
        <ScrollView style={styles.preview} nestedScrollEnabled>
          <ChatMarkdown text={view.text} width={width} />
        </ScrollView>
      ) : null}
    </View>
  );
}

/** A job that waits for the user: where it comes from, why, what it asks, and the buttons that fit it. */
export function FactoryInboxRow({
  projectId,
  row,
  job,
  busy,
  isSpecAsked,
  onWords,
  onSend,
  onOpen,
}: {
  projectId: string;
  row: InboxRow;
  job: FactoryJobDto;
  busy: boolean;
  isSpecAsked: boolean;
  onWords: (job: FactoryJobDto, mode: ComposerMode) => void;
  onSend: (action: FactoryRemoteAction) => void;
  onOpen: (jobId: string) => void;
}) {
  // A computer older than the files of a job cannot show its spec.
  const canRead = useCapability('read-factory-job-file');
  return (
    <View style={styles.card}>
      <View style={styles.head}>
        <Text style={styles.source}>{row.source}</Text>
        <Text style={styles.reason}>{row.reason}</Text>
      </View>
      <Pressable onPress={() => onOpen(row.id)} accessibilityRole="button">
        <Text style={styles.title} numberOfLines={3}>
          {row.title}
        </Text>
      </Pressable>
      {row.merge ? <FactoryJobMerge hint={row.merge} /> : row.question ? <Text style={styles.question}>{row.question}</Text> : null}
      {row.specReview && canRead ? <SpecPreview projectId={projectId} job={job} isAsked={isSpecAsked} /> : null}
      <View style={styles.actions}>
        {row.buttons.map((button) => (
          <FactoryButton
            key={button.action}
            label={button.label}
            disabled={busy}
            danger={button.action === 'reject'}
            onPress={() => {
              const request = buttonRequest(job, button.action);
              if (request) onSend(request);
              else if (button.mode) onWords(job, button.mode);
            }}
          />
        ))}
        <FactoryButton label={OPEN_LABEL} onPress={() => onOpen(row.id)} />
        {row.pr?.url ? <FactoryButton label="Open PR" onPress={() => openInAppBrowser(row.pr?.url ?? '')} /> : null}
      </View>
    </View>
  );
}

/** A job of the board: its title, where it is, how its checks and reviews stand. Tapping it opens the job. */
export function FactoryBoardRow({ row, onOpen }: { row: JobRow; onOpen: (jobId: string) => void }) {
  return (
    <Pressable onPress={() => onOpen(row.id)} style={({ pressed }) => [styles.board, pressed && styles.pressed]} accessibilityRole="button" accessibilityLabel={jobLabel(row)}>
      <Text style={styles.title} numberOfLines={2}>
        {row.title}
      </Text>
      <Text style={styles.meta}>{[row.source, row.stage, row.risk, row.round].filter(Boolean).join(' · ')}</Text>
      {row.reason === null ? null : (
        <Text style={styles.meta} numberOfLines={1}>
          {row.reason}
        </Text>
      )}
      {row.waiting === null ? null : <Text style={styles.wait}>{row.waiting}</Text>}
      {row.chips.length ? (
        <View style={styles.chips}>
          {row.chips.map((chip) => (
            <Text key={chip.key} style={[styles.chip, { color: TONES[chip.tone] ?? colors.textDim }]}>
              {chip.text}
            </Text>
          ))}
        </View>
      ) : null}
      <Text style={styles.meta}>{[row.cost, row.age, row.pr, row.active ? 'Active' : null].filter(Boolean).join(' · ')}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  card: { paddingVertical: spacing.sm, gap: 4 },
  head: { flexDirection: 'row', justifyContent: 'space-between', gap: spacing.sm },
  source: { color: colors.textFaint, fontSize: 12 },
  reason: { color: colors.attention, fontSize: 12, fontWeight: '600', flexShrink: 1, textAlign: 'right' },
  title: { color: colors.text, fontSize: 15 },
  question: { color: colors.textDim, fontSize: 13, lineHeight: 18 },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm, marginTop: spacing.xs },
  spec: { gap: spacing.xs },
  // As high as the desktop's: the buttons under it stay in reach.
  preview: { maxHeight: 280 },
  link: { color: colors.accent, fontSize: 13 },
  note: { color: colors.textFaint, fontSize: 13 },
  error: { color: colors.danger },
  board: { paddingVertical: spacing.sm, gap: 2 },
  pressed: { backgroundColor: colors.raised },
  meta: { color: colors.textFaint, fontSize: 12 },
  wait: { color: colors.attention, fontSize: 12 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  chip: { fontSize: 12, fontWeight: '600' },
});
