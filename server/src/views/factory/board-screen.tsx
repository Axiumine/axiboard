// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Factory view's first screen: how the factory is, what waits for the user, and the board by stage.
import { SEEN, reportButtons } from '@axiboard/shared/factory-jobs-rows';
import { RUN_TEXT } from '@axiboard/shared/factory-run-text';
import { emptyJobsText, type FullState } from '@axiboard/shared/factory-run-view';
import { canStopAll, pauseRequest } from '@axiboard/shared/factory-state-text';
import { useState, type ReactNode } from 'react';
import { attempt } from '../../ui/attempt';
import type { KeyBinding } from '../../ui/contract';
import { useKeys, useShell, type Shell } from '../../ui/hooks';
import { List } from '../../ui/list';
import { StyledLines } from '../../ui/styled-lines';
import { askFactory, changeAutonomy, stopAll } from './board-actions';
import { boardItems, reportLines, runLines, type BoardItem } from './board-model';
import { turnOff } from './consents';
import { send } from './send';

export type Screen = 'board' | 'queue' | 'one' | 'timeline' | 'settings';

export interface BoardProps {
  readonly projectId: string;
  readonly state: FullState;
  readonly focused: boolean;
  /** `toWrite`: it was opened from what waits for the user. */
  readonly onJob: (jobId: string, toWrite: boolean) => void;
  readonly onScreen: (screen: Screen) => void;
}

function runKeys(shell: Shell, { projectId, state }: BoardProps, run: (work: () => Promise<unknown>) => () => void): KeyBinding[] {
  const keys: KeyBinding[] = [
    { key: 'p', label: (state.paused ? RUN_TEXT.resume : RUN_TEXT.pause).toLowerCase(), run: run(() => send(shell.link, projectId, pauseRequest(!state.paused))) },
    { key: 'l', label: 'autonomy', run: run(() => changeAutonomy(shell, projectId, state)) },
    { key: 'e', label: 'turn off', run: run(() => turnOff(shell, projectId)) },
  ];
  if (canStopAll(state.jobs)) keys.push({ key: 'x', label: 'stop all', run: run(() => stopAll(shell, projectId)) });
  if (shell.link.has('ask-factory')) keys.push({ key: 'q', label: 'ask', run: run(() => askFactory(shell, projectId)) });
  return keys;
}

/** The report's buttons: it was read, and for a project that merges alone the step down. */
function reportKeys(shell: Shell, { projectId, state }: BoardProps, run: (work: () => Promise<unknown>) => () => void): KeyBinding[] {
  if (!state.report) return [];
  return reportButtons(true, state).map((button) => ({
    key: button.request.op === SEEN.op ? 'o' : 'h',
    label: button.label.toLowerCase(),
    run: run(() => send(shell.link, projectId, button.request)),
  }));
}

function boardKeys(shell: Shell, props: BoardProps, { showAll, setShowAll }: { showAll: boolean; setShowAll: (all: boolean) => void }): KeyBinding[] {
  const { state, onScreen } = props;
  const run = (work: () => Promise<unknown>) => (): void => void attempt(shell.dialogs, work);
  const keys: KeyBinding[] = [
    { key: 'r', label: 'run queue', run: () => onScreen('queue') },
    { key: '1', label: 'run one', run: () => onScreen('one') },
    { key: 's', label: 'settings', run: () => onScreen('settings') },
    { key: 'z', run: () => setShowAll(!showAll) },
    ...runKeys(shell, props, run),
    ...reportKeys(shell, props, run),
  ];
  if (state.settings.gantt !== false) keys.push({ key: 't', label: 'timeline', run: () => onScreen('timeline') });
  return keys;
}

export function BoardScreen(props: BoardProps): ReactNode {
  const { state, focused, onJob } = props;
  const shell = useShell();
  const [showAll, setShowAll] = useState(false);
  useKeys(focused, boardKeys(shell, props, { showAll, setShowAll }));
  const items = boardItems(state, Date.now(), showAll);
  return (
    <box flexDirection="column" flexGrow={1}>
      <box flexDirection="column" flexShrink={1} overflow="hidden" paddingLeft={1}>
        <StyledLines lines={[...runLines(state), ...reportLines(state)]} />
      </box>
      <List
        items={items}
        keyOf={(item: BoardItem) => item.key}
        row={(item: BoardItem) => ({ title: item.title, detail: item.detail, mark: item.mark, tone: item.tone })}
        focused={focused}
        skips={(item: BoardItem) => item.heading === true}
        onOpen={(item: BoardItem) => (item.jobId ? onJob(item.jobId, item.asks === true) : undefined)}
        empty={emptyJobsText(true)}
      />
    </box>
  );
}
