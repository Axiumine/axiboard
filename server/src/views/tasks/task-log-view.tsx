// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// One task's output in a terminal of its own, as the desktop's task log: its colours, and while the task runs every key
// goes to it, ctrl+c and the arrows too, and the terminal gives it its size. Stop and Restart are then buttons and
// commands of the palette; once it has ended the keys are the page's: run it again, scroll, go back.
import type { BoxRenderable } from '@opentui/core';
import { useCallback, useEffect, useRef, type ReactNode, type RefObject } from 'react';
import { shortProjectPath } from '@axiboard/shared/session-rows';
import { taskStateText } from '@axiboard/shared/task-output';
import { useCommands } from '../../ui/command-registry';
import { titleOf } from '../../ui/commands';
import type { KeyBinding, ViewProps } from '../../ui/contract';
import { messageOf, useKeys, useShell } from '../../ui/hooks';
import { Message, plainText, TerminalBox, useTheme, type TerminalHandle, type Tone } from '../../ui/kit';
import { clicked } from '../../ui/mouse';
import type { Command } from '../../ui/palette-model';
import { useKeysOf } from '../../ui/prefix';
import { MOTIONS, SCROLL_KEYS, type Motion } from '../terminal/scrollback';
import { scrollIn } from './task-feed';
import { stopCall, taskCommand, type TaskCall } from './tasks-data';
import { useTaskRun, type Run } from './use-task-run';

interface At {
  readonly folder: string;
  readonly label: string;
}

interface Acting {
  /** Stops the run on screen; null when the task does not run. */
  readonly stop: (() => void) | null;
  /** Runs it again, or for the first time. */
  readonly restart: () => void;
  readonly move: (motion: Motion) => void;
}

function useActing(at: At, { run, reload }: Run, frame: RefObject<BoxRenderable | null>): Acting {
  const { link, dialogs } = useShell();
  const send = (call: TaskCall): void => void taskCommand({ link, dialogs }, call).then(reload);
  const startedAt = run?.running ? run.startedAt : null;
  return {
    stop: run?.running ? () => send(stopCall(at, run)) : null,
    restart: () => send({ method: 'restart-task', ...at, startedAt }),
    move: (motion) => scrollIn(frame.current, motion),
  };
}

const command = (id: string, label: string, run: () => void): Command => ({ id, label, group: 'Task', run });

/** How long after a run ended "r" does nothing: a key on its way to the task must not run it again. */
const SETTLE_MS = 1000;

/** The page's keys once the task has ended; while it runs they are the task's, and the palette has the rest. */
function useLogKeys(focused: boolean, { stop, restart, move }: Acting, endedAt: number): void {
  const { navigation } = useShell();
  const again = (): void => {
    if (Date.now() - endedAt >= SETTLE_MS) restart();
  };
  const keys: KeyBinding[] = [{ key: 'escape', label: 'back', run: () => navigation.close() }, { key: 'r', label: 'restart', run: again }, ...SCROLL_KEYS.map(({ key, label, motion }) => ({ key, label, run: () => move(motion) }))];
  useKeys(focused && !stop, keys);
  useCommands([...(stop ? [command('task-stop', 'Stop task', stop)] : []), command('task-restart', 'Restart task', restart), ...MOTIONS.map(([id, motion]) => command(id, titleOf(id), () => move(motion)))]);
}

function stateOf({ run, error }: Run): string {
  if (error) return `Could not load retained task output: ${error}`;
  if (run === null) return 'This task has not run since the computer started.';
  if (!run) return 'Loading…';
  const state = taskStateText(run) || 'Ready';
  return run.error ? `${state} · ${plainText(run.error)}` : state;
}

function toneOf({ run, error }: Run): Tone {
  if (error || run?.state === 'failed') return 'danger';
  return run?.running ? 'ok' : 'muted';
}

/** Which task, in what state, and the buttons of the desktop's log header. */
function Head({ at, read, acting }: Readonly<{ at: At; read: Run; acting: Acting }>): ReactNode {
  const theme = useTheme();
  const palette = useKeysOf('command-palette');
  const back = useKeysOf('back');
  const { stop, restart } = acting;
  return (
    <box flexDirection="column" flexShrink={0}>
      <Message text={`${plainText(at.label)} · ${plainText(shortProjectPath(at.folder))}`} tone="accent" />
      <box flexDirection="row">
        <box flexGrow={1} flexShrink={1} flexBasis={0}>
          <Message text={stateOf(read)} tone={toneOf(read)} />
        </box>
        {stop ? (
          <text flexShrink={0} fg={theme.accent} onMouseDown={clicked(stop)}>
            {'[Stop] '}
          </text>
        ) : null}
        <text flexShrink={0} fg={theme.accent} onMouseDown={clicked(restart)}>
          {'[Restart] '}
        </text>
      </box>
      {stop ? <Message text={`Keys go to the task. Stop, Restart: ${palette} · back: ${back}`} /> : null}
    </box>
  );
}

/** The size the layout gives the terminal, told to the task each time it changes and to each new run. */
function useTaskSize({ folder, label }: At, startedAt: number | null | undefined): (cols: number, rows: number) => void {
  const { link } = useShell();
  const size = useRef<{ cols: number; rows: number } | null>(null);
  const send = useCallback((): void => {
    const now = size.current;
    // A task that ended meanwhile has no size to take.
    if (now) void link.computer('task-resize', folder, label, now.cols, now.rows).catch(() => undefined);
  }, [link, folder, label]);
  useEffect(send, [send, startedAt]);
  return (cols, rows) => {
    size.current = { cols, rows };
    send();
  };
}

function Log({ folder, label, focused }: Readonly<At & { focused: boolean }>): ReactNode {
  const { link, dialogs } = useShell();
  const screen = useRef<TerminalHandle>(null);
  const frame = useRef<BoxRenderable>(null);
  const at = { folder, label };
  const read = useTaskRun(folder, label, screen);
  const acting = useActing(at, read, frame);
  const resize = useTaskSize(at, read.run?.startedAt);
  useLogKeys(focused, acting, read.run?.endedAt ?? 0);
  const input = (data: string): void => void link.computer('task-input', folder, label, data).catch((error: unknown) => dialogs.notice(messageOf(error), 'error'));
  return (
    <box flexDirection="column" flexGrow={1} flexShrink={1} flexBasis={0} minHeight={1}>
      <Head at={at} read={read} acting={acting} />
      <box ref={frame} flexDirection="column" flexGrow={1} flexShrink={1} flexBasis={0} minHeight={1}>
        <TerminalBox handle={screen} focused={focused && acting.stop !== null} onInput={input} onResize={resize} />
      </box>
    </box>
  );
}

export function TaskLogView({ target, focused }: ViewProps): ReactNode {
  const { folder } = target;
  const label = target.focusOn?.label;
  if (!folder || !label) return <Message text="Choose a task in Tasks." />;
  return <Log key={`${folder}\n${label}`} folder={folder} label={label} focused={focused} />;
}
