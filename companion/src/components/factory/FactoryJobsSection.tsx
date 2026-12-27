// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { useState } from 'react';
import { Pressable, StyleSheet, Text, View, type ViewInstance } from 'react-native';

import { boardOf, inboxOf, jobById, reportButtons, reportOf } from '@/factory/jobs-model';
import { LIST, useJobStore, useOpenJob, type Asked } from '@/factory/job-store';
import { emptyJobsText, jobBesideList } from '@/factory/run-model';
import { useAreaWidth } from '@/layout/size';
import type { Project } from '@/projects/model';
import { colors, spacing } from '@/theme';
import type { FactoryStateDto } from '@axiboard/shared/remote/dto-factory';
import { Section } from '../project/Section';
import { Sought } from '../project/Sought';
import { takesMessages } from '@/factory/job-model';
import { FactoryJobDetail } from './FactoryJobDetail';
import { FactoryBoardRow, FactoryInboxRow } from './FactoryJobRow';
import { useJobWords } from './FactoryJobWords';
import { FactoryReport } from './FactoryReport';

type ListProps = {
  project: Project;
  state: FactoryStateDto;
  now: number;
  full: boolean;
  /** Scrolls to what a widget of the Overview asked for. */
  onReveal: (row: ViewInstance) => void;
};

/** The report, what waits for the user and the board by stage: the desktop's inbox and board as lists. Tapping a job opens it. */
function JobsList({ project, state, now, full, asked, onOpen, onReveal }: ListProps & { asked: Asked | null; onOpen: (jobId: string) => void }) {
  const { ask, busy, send, element } = useJobWords(project.id, LIST);
  const [showAll, setShowAll] = useState(false);
  const report = reportOf(state);
  const parts = inboxOf(state.jobs);
  const board = boardOf(state, now, showAll);
  const cut = board.reduce((sum, column) => sum + column.more, 0);
  return (
    <>
      {report ? (
        <FactoryReport
          groups={report}
          buttons={reportButtons(full, state)}
          busy={busy}
          onSend={(action) => {
            void send(action);
          }}
        />
      ) : null}
      {parts.map((part) => (
        <Section key={part.key} title={`${part.label} · ${part.rows.length}`}>
          {part.rows.map((row) => {
            const job = jobById(state, row.id);
            const isAsked = !!asked?.at && asked.jobId === row.id;
            return job ? (
              <Sought key={row.id} isWanted={isAsked} onReveal={onReveal}>
                <FactoryInboxRow
                  projectId={project.id}
                  row={row}
                  job={job}
                  busy={busy}
                  isSpecAsked={isAsked && asked?.at === 'spec'}
                  onWords={ask}
                  onSend={(action) => {
                    void send(action);
                  }}
                  onOpen={onOpen}
                />
              </Sought>
            ) : null;
          })}
        </Section>
      ))}
      {board.map((column) => (
        <Section key={column.key} title={`${column.label} · ${column.rows.length + column.more}`}>
          {column.rows.map((row) => (
            <FactoryBoardRow key={row.id} row={row} onOpen={onOpen} />
          ))}
        </Section>
      ))}
      {cut > 0 || showAll ? (
        <Pressable onPress={() => setShowAll(!showAll)} style={styles.more} accessibilityRole="button">
          <Text style={styles.moreText}>{showAll ? 'Show fewer finished jobs' : `Show ${cut} more finished ${cut === 1 ? 'job' : 'jobs'}`}</Text>
        </Pressable>
      ) : null}
      {!state.jobs.length && state.enabled ? <Text style={styles.empty}>{emptyJobsText(full)}</Text> : null}
      {element}
    </>
  );
}

/**
 * The jobs of the Factory tab: the report of what happened while the user was away, what waits for them (answer, approve a spec,
 * ask for changes, retry, send feedback, reject, merge a branch by hand) and the board by stage, with the desktop's words. A job opens
 * on a screen of its own, with "‹ Jobs" to go back; in a wide window (a tablet, or Axiboard Remote on a computer) it opens beside the list. `active` is false
 * while the tab is behind another: its job's live log is not read then. `full` is whether the computer has the whole tab: when it has
 * not, the report is read only (an older computer refuses its buttons).
 */
export function FactoryJobsSection({ project, state, now, full, active = true, onReveal }: ListProps & { active?: boolean }) {
  const [openId, open] = useOpenJob(project.id);
  const width = useAreaWidth();
  const wide = jobBesideList(width);
  const job = jobById(state, openId);
  const asked = useJobStore((store) => store.asked[project.id] ?? null);
  const seek = useJobStore((store) => store.seek);
  const reveal = (row: ViewInstance) => {
    onReveal(row);
    seek(project.id, null);
  };
  const list = <JobsList project={project} state={state} now={now} full={full} asked={asked} onOpen={open} onReveal={reveal} />;
  if (!job) return list;
  const detail = (
    <Sought isWanted={!asked?.at && asked?.jobId === job.id} onReveal={reveal}>
      <FactoryJobDetail projectId={project.id} job={job} messages={takesMessages(state)} watching={active} onBack={() => open(null)} />
    </Sought>
  );
  return wide ? (
    <View style={styles.beside}>
      <View style={styles.pane}>{list}</View>
      <View style={styles.pane}>{detail}</View>
    </View>
  ) : (
    detail
  );
}

const styles = StyleSheet.create({
  empty: { color: colors.textFaint, fontSize: 13, padding: spacing.lg },
  more: { padding: spacing.lg },
  moreText: { color: colors.accent, fontSize: 14 },
  beside: { flexDirection: 'row', alignItems: 'flex-start' },
  pane: { flex: 1 },
});
