// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The overview of a period, with what can be done on it.
import type { ActivityPeriod, PickedSignal } from '@axiboard/shared/activity-rows';
import { allSignals, signalText } from '@axiboard/shared/activity-text';
import type { ActivityOverview } from '@axiboard/shared/activity-types';
import type { ReactNode } from 'react';
import { attempt } from '../../ui/attempt';
import type { KeyBinding } from '../../ui/contract';
import { useKeys, useShell, type Shell } from '../../ui/hooks';
import { Scroll } from '../../ui/scroll';
import { StyledLines } from '../../ui/styled-lines';
import { useWidth } from '../../ui/use-width';
import { VIEW_IDS } from '../links';
import { changeSetting, restoreMemoryCopy, reviewSessions, updateMemory } from './changes';
import { downloadHistory } from './history';
import { overviewLines } from './model';

export interface OverviewTabProps {
  readonly projectId: string;
  readonly period: ActivityPeriod;
  readonly overview: ActivityOverview;
  readonly focused: boolean;
  readonly onSignal: (signal: PickedSignal) => void;
  readonly reload: () => void;
}

async function pickSignal({ dialogs }: Shell, overview: ActivityOverview): Promise<PickedSignal | null> {
  const signals = allSignals(overview);
  const choices = signals.map((signal, at) => ({ id: String(at), title: signalText(signal).subject, detail: signalText(signal).detail }));
  const picked = await dialogs.pick({ title: 'Show the actions of which signal?', choices });
  const signal = picked === null ? undefined : signals[Number(picked)];
  return signal ? { kind: signal.kind, subject: signal.subject } : null;
}

async function openReview({ dialogs, navigation }: Shell, { projectId, overview }: OverviewTabProps): Promise<void> {
  const choices = overview.reviews.map((review) => ({ id: review.sessionId, title: new Date(review.at).toLocaleString('en-US') }));
  const sessionId = await dialogs.pick({ title: 'Open which review?', choices });
  if (sessionId) navigation.open(VIEW_IDS.session, { projectId, sessionId });
}

function reviewKeys(shell: Shell, props: OverviewTabProps, run: (work: () => Promise<unknown>) => () => void): KeyBinding[] {
  const { overview, projectId, onSignal } = props;
  if (!overview.settings.review) return [];
  const keys: KeyBinding[] = [{ key: 'v', label: 'review sessions', run: run(() => reviewSessions(shell, projectId)) }];
  if (allSignals(overview).length) {
    const show = async (): Promise<void> => {
      const signal = await pickSignal(shell, overview);
      if (signal) onSignal(signal);
    };
    keys.push({ key: 's', label: 'signals', run: run(show) });
  }
  if (overview.reviews.length) keys.push({ key: 'o', label: 'open review', run: run(() => openReview(shell, props)) });
  return keys;
}

function changeKeys(shell: Shell, props: OverviewTabProps): KeyBinding[] {
  const { overview, projectId, period, reload } = props;
  const run = (work: () => Promise<unknown>) => (): void => void attempt(shell.dialogs, work).then(reload);
  const keys: KeyBinding[] = [{ key: 'w', label: 'settings', run: run(() => changeSetting(shell, projectId)) }, ...reviewKeys(shell, props, run)];
  if (overview.settings.memory && shell.link.has('start-memory-update')) {
    keys.push({ key: 'u', label: 'update memory.md', run: run(() => updateMemory(shell, projectId)) }, { key: 'm', label: 'restore memory.md', run: run(() => restoreMemoryCopy(shell, projectId)) });
  }
  if (shell.link.has('prepare-history-download')) {
    keys.push({ key: 'h', label: 'history', run: run(() => downloadHistory(shell, { projectId, period, settings: overview.settings })) });
  }
  return keys;
}

export function OverviewTab(props: OverviewTabProps): ReactNode {
  const shell = useShell();
  const { ref, width, measure } = useWidth();
  useKeys(props.focused, changeKeys(shell, props));
  return (
    <box ref={ref} flexDirection="column" flexGrow={1} onSizeChange={measure}>
      <Scroll focused={props.focused}>
        <StyledLines lines={overviewLines(props.overview, width)} />
      </Scroll>
    </box>
  );
}
