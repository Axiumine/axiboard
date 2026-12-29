// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The timeline of the jobs.
import type { FullState } from '@axiboard/shared/factory-run-view';
import { useState, type ReactNode } from 'react';
import { useKeys } from '../../ui/hooks';
import { List } from '../../ui/list';
import { Message } from '../../ui/state';
import { useWidth } from '../../ui/use-width';
import { timelineOf } from './timeline-model';

export interface TimelineProps {
  readonly state: FullState;
  readonly focused: boolean;
  readonly onJob: (jobId: string) => void;
  readonly onBack: () => void;
}

export function TimelineScreen({ state, focused, onJob, onBack }: TimelineProps): ReactNode {
  const { ref, width, measure } = useWidth();
  const [selected, setSelected] = useState<string | null>(null);
  useKeys(focused, [{ key: 'escape', label: 'jobs', run: onBack }]);
  const name = Math.max(12, Math.min(28, Math.floor(width / 4)));
  // The mark of the cursor and the gap between the name and the track.
  const timeline = timelineOf(state.jobs, Date.now(), width - name - 4);
  const shown = timeline.rows.find((row) => row.id === selected) ?? timeline.rows[0];
  return (
    <box ref={ref} flexDirection="column" flexGrow={1} onSizeChange={measure}>
      {/* With no job there is no span of time to mark. */}
      {shown ? <Message text={`${' '.repeat(name + 2)}${timeline.axis}`} /> : null}
      <List items={timeline.rows} keyOf={(row) => row.id} row={(row) => ({ title: `${row.title.slice(0, name).padEnd(name)} ${row.track}` })} focused={focused} onSelect={(row) => setSelected(row.id)} onOpen={(row) => onJob(row.id)} empty="No jobs in the last day." />
      {shown ? <Message text={`${shown.stage}. ${shown.words}`} tone="text" /> : null}
      <Message text="█ done  ▓ running  ░ still to come" />
    </box>
  );
}
