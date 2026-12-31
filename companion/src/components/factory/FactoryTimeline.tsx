// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { rowLabel, slotWidth, timelineOf, type TimelineBar } from '@/factory/gantt-model';
import { jobById } from '@/factory/jobs-model';
import { useOpenJob } from '@/factory/job-store';
import { useAreaWidth } from '@/layout/size';
import { jobBesideList } from '@/factory/run-model';
import type { Project } from '@/projects/model';
import { chrome, colors, spacing } from '@/theme';
import { NO_JOBS } from '@axiboard/shared/factory-board-model';
import type { FactoryStateDto } from '@axiboard/shared/remote/dto-factory';
import { Section } from '../project/Section';
import { takesMessages } from '@/factory/job-model';
import { FactoryJobDetail } from './FactoryJobDetail';

const percent = (value: number): `${number}%` => `${value * 100}%`;

function Bar({ bar, slot }: { bar: TimelineBar; slot: number }) {
  if (bar.kind === 'planned') {
    return (
      <View style={[styles.bar, styles.planned, { left: bar.slot * slot, width: slot - 3 }]} accessibilityLabel={bar.title}>
        <Text style={styles.plannedText} numberOfLines={1}>
          {bar.text}
        </Text>
      </View>
    );
  }
  return (
    <View style={[styles.bar, bar.kind === 'running' ? styles.running : styles.done, { left: percent(bar.from), width: percent(bar.span) }]} accessibilityLabel={bar.title}>
      {bar.text === null ? null : (
        <Text style={[styles.barText, bar.kind === 'running' && styles.onRunning]} numberOfLines={1}>
          {bar.text}
        </Text>
      )}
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
  const area = useAreaWidth();
  // Beside the Timeline, as the desktop's panel is beside the Gantt view, the job takes half of a wide window.
  const beside = jobBesideList(area);
  // A slot gives way on a narrow screen, so the bars of the stages that were run always have room.
  const slot = slotWidth((job && beside ? area / 2 : area) - spacing.lg * 2, slots);
  const detail = job ? <FactoryJobDetail projectId={project.id} job={job} messages={takesMessages(state)} watching={active} onBack={() => open(null)} /> : null;
  if (detail && !beside) return detail;
  const chart =
    rows.length === 0 ? (
      <Text style={styles.empty}>{NO_JOBS}</Text>
    ) : (
      <Section title="Stage times">
        <View style={styles.axis}>
          <View style={styles.real}>
            {ticks.map((tick) => (
              <Text key={tick.at} style={[styles.tick, { left: percent(tick.at) }, tick.at === 1 && styles.last]}>
                {tick.label}
              </Text>
            ))}
          </View>
          <View style={{ width: slots * slot }} />
        </View>
        {rows.map((row) => (
          <Pressable key={row.id} onPress={() => open(row.id)} style={({ pressed }) => [styles.row, pressed && styles.pressed, !row.running && styles.over]} accessibilityRole="button" accessibilityLabel={rowLabel(row)}>
            <Text style={styles.title} numberOfLines={1}>
              {row.title}
            </Text>
            <Text style={styles.stage}>{row.stage}</Text>
            <View style={styles.track}>
              <View style={styles.real}>
                {row.bars
                  .filter((bar) => bar.kind !== 'planned')
                  .map((bar) => (
                    <Bar key={bar.key} bar={bar} slot={slot} />
                  ))}
              </View>
              <View style={{ width: slots * slot }}>
                {row.bars
                  .filter((bar) => bar.kind === 'planned')
                  .map((bar) => (
                    <Bar key={bar.key} bar={bar} slot={slot} />
                  ))}
              </View>
            </View>
          </Pressable>
        ))}
      </Section>
    );
  return detail ? (
    <View style={styles.beside}>
      <View style={styles.pane}>{chart}</View>
      <View style={styles.pane}>{detail}</View>
    </View>
  ) : (
    chart
  );
}

const styles = StyleSheet.create({
  empty: { color: colors.textFaint, fontSize: 13, padding: spacing.lg },
  beside: { flexDirection: 'row', alignItems: 'flex-start' },
  pane: { flex: 1 },
  axis: { flexDirection: 'row', height: 16, marginBottom: spacing.xs },
  track: { flexDirection: 'row', height: 24, marginTop: 4 },
  real: { flex: 1, position: 'relative' },
  tick: { position: 'absolute', top: 0, color: colors.textFaint, fontSize: 12 },
  last: { transform: [{ translateX: '-100%' }] },
  row: { paddingVertical: spacing.sm },
  over: { opacity: 0.7 },
  pressed: { backgroundColor: colors.raised },
  title: { color: colors.text, fontSize: 15 },
  stage: { color: colors.textFaint, fontSize: 12 },
  bar: { position: 'absolute', top: 0, height: 22, borderRadius: 4, justifyContent: 'center', paddingHorizontal: 4, overflow: 'hidden' },
  done: { backgroundColor: colors.raised, borderWidth: 1, borderColor: colors.accent },
  // A fill with its own text, as a button has, so the label of the running bar can be read.
  running: { backgroundColor: chrome.button.background },
  // A slot is 56 dp at most: with less padding and a smaller font, "PR ready" fits in it whole.
  planned: { borderWidth: 1, borderColor: colors.border, borderStyle: 'dashed', paddingHorizontal: 1 },
  barText: { color: colors.text, fontSize: 12 },
  onRunning: { color: chrome.button.text, fontWeight: '600' },
  plannedText: { color: colors.textFaint, fontSize: 12, textAlign: 'center' },
});
