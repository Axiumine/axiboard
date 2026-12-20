// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { boardOf, inboxOf, jobById, reportButtons, reportOf } from '@/factory/jobs-model';
import { useOpenJob } from '@/factory/job-store';
import { useAreaWidth } from '@/layout/size';
import type { Project } from '@/projects/model';
import { ON_COMPUTER } from '@/shell/words';
import { colors, spacing } from '@/theme';
import { NO_JOBS } from '@axiboard/shared/factory-board-model';
import type { FactoryStateDto } from '@axiboard/shared/remote/dto-factory';
import { Section } from '../project/Section';
import { FactoryJobDetail } from './FactoryJobDetail';
import { FactoryBoardRow, FactoryInboxRow } from './FactoryJobRow';
import { useJobWords } from './FactoryJobWords';
import { FactoryReport } from './FactoryReport';

/** The width from which a job opens beside the list, as the desktop's panel does, on a computer (Axiboard Remote). */
const WIDE = 744;

/** The report, what waits for the user and the board by stage: the desktop's inbox and board as lists. Tapping a job opens it. */
function JobsList({ project, state, now, full, onOpen }: { project: Project; state: FactoryStateDto; now: number; full: boolean; onOpen: (jobId: string) => void }) {
  const { ask, busy, send, element } = useJobWords(project.id);
  const [showAll, setShowAll] = useState(false);
  const report = reportOf(state);
  const parts = inboxOf(state.jobs);
  const board = boardOf(state, now, showAll);
  const cut = board.reduce((sum, column) => sum + column.more, 0);
  return (
    <>
      {report ? <FactoryReport groups={report} buttons={reportButtons(full, state)} busy={busy} onSend={(action) => { void send(action); }} /> : null}
      {parts.map((part) => (
        <Section key={part.key} title={`${part.label} · ${part.rows.length}`}>
          {part.rows.map((row) => {
            const job = jobById(state, row.id);
            return job ? <FactoryInboxRow key={row.id} projectId={project.id} row={row} job={job} busy={busy} onWords={ask} onSend={(action) => { void send(action); }} onOpen={onOpen} /> : null;
          })}
        </Section>
      ))}
      {board.map((column) => (
        <Section key={column.key} title={`${column.label} · ${column.rows.length + column.more}`}>
          {column.rows.map((row) => <FactoryBoardRow key={row.id} row={row} onOpen={onOpen} />)}
        </Section>
      ))}
      {cut > 0 || showAll ? (
        <Pressable onPress={() => setShowAll(!showAll)} style={styles.more} accessibilityRole="button">
          <Text style={styles.moreText}>{showAll ? 'Show fewer finished jobs' : `Show ${cut} more finished ${cut === 1 ? 'job' : 'jobs'}`}</Text>
        </Pressable>
      ) : null}
      {!state.jobs.length && state.enabled ? <Text style={styles.empty}>{NO_JOBS}</Text> : null}
      {element}
    </>
  );
}

/**
 * The jobs of the Factory tab: the report of what happened while the user was away, what waits for them (answer, approve a spec,
 * ask for changes, retry, send feedback, reject, merge a branch by hand) and the board by stage, with the desktop's words. A job opens
 * on a screen of its own, with "‹ Jobs" to go back; on a computer with a wide window it opens beside the list. `active` is false
 * while the tab is behind another: its job's live log is not read then. `full` is whether the computer has the whole tab: when it has
 * not, the report is read only (an older computer refuses its buttons).
 */
export function FactoryJobsSection({ project, state, now, full, active = true }: { project: Project; state: FactoryStateDto; now: number; full: boolean; active?: boolean }) {
  const [openId, open] = useOpenJob(project.id);
  const width = useAreaWidth();
  const wide = ON_COMPUTER && width >= WIDE;
  const job = jobById(state, openId);
  const list = <JobsList project={project} state={state} now={now} full={full} onOpen={open} />;
  if (!job) return list;
  const detail = <FactoryJobDetail projectId={project.id} job={job} watching={active} onBack={() => open(null)} />;
  return wide ? <View style={styles.beside}><View style={styles.pane}>{list}</View><View style={styles.pane}>{detail}</View></View> : detail;
}

const styles = StyleSheet.create({
  empty: { color: colors.textFaint, fontSize: 13, padding: spacing.lg },
  more: { padding: spacing.lg },
  moreText: { color: colors.accent, fontSize: 14 },
  beside: { flexDirection: 'row', alignItems: 'flex-start' },
  pane: { flex: 1 },
});
