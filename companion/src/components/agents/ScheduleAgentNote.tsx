// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { StyleSheet, Text } from 'react-native';

import { scheduleAgentName, scheduleAgentNote } from '@/agents/schedules';
import type { Schedule } from '@axiboard/shared/remote/dto';
import { colors } from '@/theme';

/** The agent of a task being edited: the phone shows it, and saving keeps it. */
export function ScheduleAgentNote({ task }: { task: Schedule }) {
  const name = scheduleAgentName(task);
  if (!name) return null;
  const note = scheduleAgentNote(task);
  return (
    <>
      <Text style={styles.text}>{`Runs with ${name}. The agent of a task is chosen on the computer.`}</Text>
      {note ? <Text style={styles.note}>{note}</Text> : null}
    </>
  );
}

const styles = StyleSheet.create({
  text: { color: colors.textDim, fontSize: 13 },
  note: { color: colors.attention, fontSize: 13 },
});
