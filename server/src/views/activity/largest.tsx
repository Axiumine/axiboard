// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The actions that gave back the most, the largest first: what fills the context of the agents. Only the size of an
// answer is kept, so its text is read in the conversation of its session, where "s" goes.
import type { ActivityLargeOutput } from '@axiboard/shared/activity-types';
import { useState, type ReactNode } from 'react';
import { useKeys } from '../../ui/hooks';
import { Message } from '../../ui/state';
import { ActionList } from './actions-list';

export interface LargestProps {
  readonly projectId: string;
  readonly actions: readonly ActivityLargeOutput[];
  readonly focused: boolean;
  readonly onBack: () => void;
  readonly onSession: (sessionId: string) => void;
}

export function Largest({ projectId, actions, focused, onBack, onSession }: LargestProps): ReactNode {
  const [reading, setReading] = useState(false);
  useKeys(focused && !reading, [{ key: 'escape', label: 'overview', run: onBack }]);
  const titles = Object.fromEntries(actions.map((action) => [action.sessionId, action.title]));
  const from = { actions, titles, error: null, loading: false, data: actions, more: null };
  return (
    <box flexDirection="column" flexGrow={1}>
      <Message text="Largest outputs" tone="accent" />
      <ActionList projectId={projectId} from={from} focused={focused} withSession withSize onSession={onSession} onReading={setReading} empty="No output was measured in this period." />
    </box>
  );
}
