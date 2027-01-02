// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { useState } from 'react';

import { Sheet } from '@/components/Sheet';
import { TextPrompt } from '@/components/TextPrompt';
import type { Project } from '@/projects/model';
import { pickedTime, TIME_SHAPE, timeText } from '@/projects/picked-time';
import { resolveSnoozePresets } from '@axiboard/shared/snooze';

/** The next full hour but for what is left of this one: where the field starts. */
function nextHour(): Date {
  const date = new Date(Date.now() + 3_600_000);
  date.setMinutes(0, 0, 0);
  return date;
}

const inTheFuture = (text: string): boolean => (pickedTime(text)?.getTime() ?? 0) > Date.now();

/** Until when a project is snoozed: the desktop's choices, or a time that is written. */
export function SnoozeSheet({ project, visible, onClose, onSnooze }: { project: Pick<Project, 'name'>; visible: boolean; onClose: () => void; onSnooze: (until: string) => void }) {
  const [start, setStart] = useState<string | null>(null);
  const presets = resolveSnoozePresets().map(({ label, whenLabel, snoozedUntil }) => ({ label, hint: whenLabel, onPress: () => onSnooze(snoozedUntil) }));
  return (
    <>
      <Sheet visible={visible} title="Snooze until" options={[...presets, { label: 'Pick a time…', onPress: () => setStart(timeText(nextHour())) }]} onClose={onClose} />
      <TextPrompt
        visible={start !== null}
        title={`Snooze ${project.name}`}
        message="The project moves to the Snoozed shelf until then. Its sessions keep running."
        placeholder={TIME_SHAPE}
        initialValue={start ?? ''}
        confirm="Snooze"
        autoCapitalize="none"
        canSubmit={inTheFuture}
        onClose={() => setStart(null)}
        onSubmit={(text) => {
          const until = pickedTime(text);
          if (until) onSnooze(until.toISOString());
        }}
      />
    </>
  );
}
