// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';

import { FactoryButton } from '@/components/factory/FactoryButton';
import { InfoRow } from '@/components/project/Section';
import { request, useConnection } from '@/store/connection';
import { colors, spacing } from '@/theme';
import type { ScheduleCalendarDay } from '@axiboard/shared/remote/dto';

// Monday, as the desktop takes it when the system does not say.
const FIRST_DAY = 1;
const time = (ms: number) => new Date(ms).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });

/** The month of the scheduled tasks that are on: the days with runs, and the runs of the day chosen. */
export function ScheduleCalendar({ projectId, onOpen }: { projectId?: string; onOpen: (scheduleId: string) => void }) {
  const online = useConnection((s) => s.status.state === 'online');
  const [month, setMonth] = useState(() => new Date(new Date().getFullYear(), new Date().getMonth(), 1));
  const [chosen, setChosen] = useState<string | null>(null);
  const calendar = useQuery({
    queryKey: ['schedule-calendar', projectId || '', month.getTime()],
    queryFn: () => request('get-schedule-calendar', [{ year: month.getFullYear(), month: month.getMonth(), firstDay: FIRST_DAY, projectId }]),
    enabled: online,
  });
  const days: ScheduleCalendarDay[] = calendar.data?.days || [];
  const day = days.find((d) => d.key === chosen) || days.find((d) => d.today);
  const step = (by: number) => { setChosen(null); setMonth(new Date(month.getFullYear(), month.getMonth() + by, 1)); };
  const skipped = calendar.data?.skipped || 0;
  return (
    <View style={styles.block}>
      <View style={styles.head}>
        <FactoryButton label="‹" accessibilityLabel="Previous month" onPress={() => step(-1)} />
        <Text style={styles.month}>{month.toLocaleDateString(undefined, { month: 'long', year: 'numeric' })}</Text>
        <FactoryButton label="›" accessibilityLabel="Next month" onPress={() => step(1)} />
      </View>
      {calendar.isLoading ? <ActivityIndicator color={colors.accent} /> : null}
      {calendar.error ? <Text style={styles.error}>{(calendar.error as Error).message}</Text> : null}
      <View style={styles.grid}>
        {days.map((d) => (
          <Pressable key={d.key} onPress={() => setChosen(d.key)} style={[styles.day, d.today && styles.today, d.key === day?.key && styles.chosen]} accessibilityRole="button" accessibilityLabel={`${d.key}, ${d.runs.length} planned`}>
            <Text style={[styles.number, !d.inMonth && styles.outside]}>{d.day}</Text>
            <View style={[styles.dot, !!d.runs.length && styles.dotOn]} />
          </Pressable>
        ))}
      </View>
      {day ? (
        day.runs.length
          ? day.runs.map((run) => (
            <InfoRow key={`${run.scheduleId}-${run.at}`} title={run.name} meta={[run.allDay ? run.text : time(run.at), run.state].join(' · ')} onPress={() => onOpen(run.scheduleId)} />
          ))
          : <Text style={styles.note}>Nothing planned</Text>
      ) : null}
      {skipped ? <Text style={styles.note}>{skipped === 1 ? '1 task is' : `${skipped} tasks are`} off or paused, and not shown.</Text> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  block: { padding: spacing.lg, gap: spacing.sm },
  head: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  month: { color: colors.text, fontSize: 16, fontWeight: '600' },
  grid: { flexDirection: 'row', flexWrap: 'wrap' },
  day: { width: `${100 / 7}%`, alignItems: 'center', paddingVertical: 6, borderRadius: 8 },
  today: { backgroundColor: colors.surface },
  chosen: { backgroundColor: colors.raised },
  number: { color: colors.text, fontSize: 14 },
  outside: { color: colors.textFaint },
  dot: { width: 5, height: 5, borderRadius: 3, marginTop: 3 },
  dotOn: { backgroundColor: colors.accent },
  note: { color: colors.textFaint, fontSize: 13 },
  error: { color: colors.danger, fontSize: 13 },
});
