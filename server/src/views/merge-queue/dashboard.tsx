// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// git-mq's own dashboard, read only, in a terminal inside the interface: q quits it, shift+tab takes the keyboard back.
import { useEffect, useRef, useState, type ReactNode, type RefObject } from 'react';
import { messageOf, useEngineEvent, useKeys, useShell } from '../../ui/hooks';
import { Message } from '../../ui/kit';
import { TerminalBox, type TerminalHandle } from '../../ui/terminal-box';

const CLOSED = 'The dashboard closed.';

interface Terminal {
  readonly handle: RefObject<TerminalHandle | null>;
  readonly resize: (cols: number, rows: number) => void;
  readonly send: (data: string) => void;
}

const quiet = (asked: Promise<unknown>): void => {
  void asked.catch(() => undefined);
};

/** Hears the dashboard's output, keeping what comes before its id is known. */
function useOutput(handle: RefObject<TerminalHandle | null>, id: RefObject<string | null>, onOver: (why: string) => void): () => void {
  /** What came before the computer said which dashboard is this one. */
  const early = useRef<(readonly [string, readonly unknown[]])[]>([]);
  const hear = (event: string, args: readonly unknown[]): void => {
    if (args[0] !== id.current) return;
    if (event === 'merge-queue-dashboard-data') handle.current?.write(String(args[1]));
    else onOver(CLOSED);
  };
  useEngineEvent(({ event, args }) => {
    if (event !== 'merge-queue-dashboard-data' && event !== 'merge-queue-dashboard-exit') return;
    if (id.current) hear(event, args);
    else early.current.push([event, args]);
  });
  return () => {
    for (const [event, args] of early.current.splice(0)) hear(event, args);
  };
}

/** The dashboard this view opened on the computer: opened at its first size, closed with the view. */
function useDashboard(projectId: string, onOver: (why: string) => void): Terminal {
  const { link } = useShell();
  const handle = useRef<TerminalHandle | null>(null);
  const id = useRef<string | null>(null);
  const state = useRef({ opening: false, gone: false });
  const replay = useOutput(handle, id, onOver);
  useEffect(
    () => () => {
      state.current.gone = true;
      if (id.current) quiet(link.request('close-merge-queue-dashboard', id.current));
    },
    [link],
  );
  const open = async (size: { cols: number; rows: number }): Promise<void> => {
    const answer = await link.request('open-merge-queue-dashboard', projectId, size);
    if (!answer.id) {
      onOver(answer.error ?? CLOSED);
      return;
    }
    if (state.current.gone) {
      quiet(link.request('close-merge-queue-dashboard', answer.id));
      return;
    }
    id.current = answer.id;
    replay();
  };
  const resize = (cols: number, rows: number): void => {
    if (id.current) {
      quiet(link.request('resize-merge-queue-dashboard', id.current, { cols, rows }));
      return;
    }
    if (state.current.opening) return;
    state.current.opening = true;
    open({ cols, rows }).catch((error: unknown) => onOver(messageOf(error)));
  };
  const send = (data: string): void => {
    if (id.current) quiet(link.request('merge-queue-dashboard-input', id.current, data));
  };
  return { handle, resize, send };
}

function Watching({ projectId, focused, onOver }: Readonly<{ projectId: string; focused: boolean; onOver: (why: string) => void }>): ReactNode {
  const { handle, resize, send } = useDashboard(projectId, onOver);
  return <TerminalBox handle={handle} focused={focused} onInput={send} onResize={resize} />;
}

export function Dashboard({ projectId, focused, onClose }: Readonly<{ projectId: string; focused: boolean; onClose: () => void }>): ReactNode {
  const [over, setOver] = useState<string | null>(null);
  useKeys(focused, [{ key: 'shift+tab', label: 'close', run: onClose }, ...(over ? [{ key: 'o', label: 'open again', run: () => setOver(null) }] : [])]);
  return (
    <>
      <Message text="The queue's own dashboard, read only. Arrows and tab move in it, q quits it, shift+tab closes it." />
      {over ? <Message text={over} tone="warning" /> : <Watching projectId={projectId} focused={focused} onOver={setOver} />}
    </>
  );
}
