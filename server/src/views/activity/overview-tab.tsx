// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The overview of a period, with what can be done on it.
import type { PickedSignal } from '@axiboard/shared/activity-rows';
import { allSignals, signalText } from '@axiboard/shared/activity-text';
import type { ActivityOverview } from '@axiboard/shared/activity-types';
import { useState, type ReactNode } from 'react';
import { attempt } from '../../ui/attempt';
import type { KeyBinding } from '../../ui/contract';
import { useKeys, useShell, type Shell } from '../../ui/hooks';
import { Scroll } from '../../ui/scroll';
import { StyledLines } from '../../ui/styled-lines';
import { useWidth } from '../../ui/use-width';
import { VIEW_IDS } from '../links';
import { restoreMemoryCopy, reviewSessions, updateMemory } from './changes';
import { pickCommand, pickTool } from './finds';
import { downloadHistory } from './history';
import { Largest } from './largest';
import { overviewLines } from './model';
import type { Found } from './search-tab';

export interface OverviewTabProps {
  readonly projectId: string;
  readonly overview: ActivityOverview;
  readonly focused: boolean;
  readonly onSignal: (signal: PickedSignal) => void;
  /** Searches the actions of a tool, or of a command. */
  readonly onFind: (found: Partial<Found>) => void;
  readonly onSession: (sessionId: string) => void;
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

/** "Schedule…": the review as a task of each week, filled in for the user to look over and save. */
function scheduleKeys({ link, navigation }: Shell, { overview, projectId }: OverviewTabProps): KeyBinding[] {
  if (!overview.settings.review || !link.has('list-schedules')) return [];
  return [{ key: 'shift+v', label: 'schedule review', run: () => navigation.open(VIEW_IDS.editSchedule, { projectId, focusOn: { review: '1' } }) }];
}

/** The rows of a list of the overview, picked to see their actions. */
function findKeys({ dialogs }: Shell, { overview, onFind }: OverviewTabProps): KeyBinding[] {
  const tool = async (): Promise<void> => {
    const picked = await pickTool(dialogs, overview.tools, { initial: '', any: false });
    if (picked !== null) onFind({ tool: picked });
  };
  const command = async (): Promise<void> => {
    const picked = await pickCommand(dialogs, overview.commands);
    if (picked !== null) onFind({ text: picked });
  };
  const byTool = overview.tools.length ? [{ key: 't', label: 'tool', run: () => void tool() }] : [];
  return overview.commands.length ? [...byTool, { key: 'c', label: 'command', run: () => void command() }] : byTool;
}

function changeKeys(shell: Shell, props: OverviewTabProps): KeyBinding[] {
  const { overview, projectId, reload } = props;
  const run = (work: () => Promise<unknown>) => (): void => void attempt(shell.dialogs, work).then(reload);
  const keys: KeyBinding[] = [...reviewKeys(shell, props, run), ...scheduleKeys(shell, props), ...findKeys(shell, props)];
  if (overview.settings.memory && shell.link.has('start-memory-update')) {
    keys.push({ key: 'u', label: 'update memory.md', run: run(() => updateMemory(shell, projectId)) }, { key: 'm', label: 'restore memory.md', run: run(() => restoreMemoryCopy(shell, projectId)) });
  }
  if (shell.link.has('prepare-history-download')) {
    keys.push({ key: 'h', label: 'history', run: run(() => downloadHistory(shell, { projectId, settings: overview.settings })) });
  }
  return keys;
}

function Page(props: OverviewTabProps & { readonly onLargest: () => void }): ReactNode {
  const shell = useShell();
  const { ref, width, measure } = useWidth();
  const largest = props.overview.largest?.length ? [{ key: 'l', label: 'largest outputs', run: props.onLargest }] : [];
  useKeys(props.focused, [...changeKeys(shell, props), ...largest]);
  return (
    <box ref={ref} flexDirection="column" flexGrow={1} onSizeChange={measure}>
      <Scroll focused={props.focused}>
        <StyledLines lines={overviewLines(props.overview, width)} />
      </Scroll>
    </box>
  );
}

export function OverviewTab(props: OverviewTabProps): ReactNode {
  const [listed, setListed] = useState(false);
  const { largest } = props.overview;
  if (listed && largest) return <Largest projectId={props.projectId} actions={largest} focused={props.focused} onBack={() => setListed(false)} onSession={props.onSession} />;
  return <Page {...props} onLargest={() => setListed(true)} />;
}
