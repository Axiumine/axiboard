// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { timelineOf, type TimelineBar } from '@/factory/gantt-model';
import { jobById } from '@/factory/jobs-model';
import { useOpenJob } from '@/factory/job-store';
import type { Project } from '@/projects/model';
import { colors, spacing } from '@/theme';
import { NO_JOBS } from '@axiboard/shared/factory-board-model';
import type { FactoryStateDto } from '@axiboard/shared/remote/dto-factory';
import { Section } from '../project/Section';
import { FactoryJobDetail } from './FactoryJobDetail';

/** How wide a slot of a stage still to come is, in dp. */
const SLOT = 56;

const percent = (value: number): `${number}%` => `${value * 100}%`;

function Bar({ bar }: { bar: TimelineBar }) {
  if (bar.kind === 'planned') {
    return <View style={[styles.bar, styles.planned, { left: bar.slot * SLOT, width: SLOT - 3 }]} accessibilityLabel={bar.title}><Text style={styles.plannedText} numberOfLines={1}>{bar.text}</Text></View>;
  }
  return (
    <View style={[styles.bar, bar.kind === 'running' ? styles.running : styles.done, { left: percent(bar.from), width: percent(bar.span) }]} accessibilityLabel={bar.title}>
      {bar.text === null ? null : <Text style={styles.barText} numberOfLines={1}>{bar.text}</Text>}
    </View>
  );
}

/**
 * The Timeline: the desktop's Gantt view. A row for each job, with a bar for every stage it went through (as long as it really took,
 * the running one growing to now) and the stages it still has to go through after them, in equal slots; the axis reads "… ago … now".
 * Tapping a row opens the job.
 */
export function FactoryTimeline({ project, state, now, active = true }: { project: Project; state: FactoryStateDto; now: number; active?: boolean }) {
  const [openId, open] = useOpenJob(project.id);
  const job = jobById(state, openId);
  const { rows, ticks, slots } = timelineOf(state.jobs, now);
  if (job) return <FactoryJobDetail projectId={project.id} job={job} watching={active} onBack={() => open(null)} />;
  if (rows.length === 0) return <Text style={styles.empty}>{NO_JOBS}</Text>;
  return (
    <Section title="Stage times">
      <View style={styles.axis}>
        <View style={styles.real}>{ticks.map((tick) => <Text key={tick.at} style={[styles.tick, { left: percent(tick.at) }, tick.at === 1 && styles.last]}>{tick.label}</Text>)}</View>
        <View style={{ width: slots * SLOT }} />
      </View>
      {rows.map((row) => (
        <Pressable key={row.id} onPress={() => open(row.id)} style={({ pressed }) => [styles.row, pressed && styles.pressed, !row.running && styles.over]} accessibilityRole="button" accessibilityLabel={`${row.title}, ${row.stage}`}>
          <Text style={styles.title} numberOfLines={1}>{row.title}</Text>
          <Text style={styles.stage}>{row.stage}</Text>
          <View style={styles.track}>
            <View style={styles.real}>{row.bars.filter((bar) => bar.kind !== 'planned').map((bar) => <Bar key={bar.key} bar={bar} />)}</View>
            <View style={{ width: slots * SLOT }}>{row.bars.filter((bar) => bar.kind === 'planned').map((bar) => <Bar key={bar.key} bar={bar} />)}</View>
          </View>
        </Pressable>
      ))}
    </Section>
  );
}

const styles = StyleSheet.create({
  empty: { color: colors.textFaint, fontSize: 13, padding: spacing.lg },
  axis: { flexDirection: 'row', height: 16, marginBottom: spacing.xs },
  track: { flexDirection: 'row', height: 24, marginTop: 4 },
  real: { flex: 1, position: 'relative' },
  tick: { position: 'absolute', top: 0, color: colors.textFaint, fontSize: 10 },
  last: { transform: [{ translateX: '-100%' }] },
  row: { paddingVertical: spacing.sm },
  over: { opacity: 0.7 },
  pressed: { backgroundColor: colors.raised },
  title: { color: colors.text, fontSize: 14 },
  stage: { color: colors.textFaint, fontSize: 12 },
  bar: { position: 'absolute', top: 0, height: 22, borderRadius: 4, justifyContent: 'center', paddingHorizontal: 4, overflow: 'hidden' },
  done: { backgroundColor: colors.raised, borderWidth: 1, borderColor: colors.accent },
  running: { backgroundColor: colors.accent, opacity: 0.85 },
  planned: { borderWidth: 1, borderColor: colors.border, borderStyle: 'dashed' },
  barText: { color: colors.text, fontSize: 10 },
  plannedText: { color: colors.textFaint, fontSize: 10, textAlign: 'center' },
});
