// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The process of a language server session (manager.ts): started, listened to, and started again when it exits on its
// own.

import type { ChildProcessWithoutNullStreams } from 'child_process';
import { MessageReader } from './framing';
import { spawnServer, type Session } from './session';
import { CRASH_LIMIT, CRASH_WINDOW_MS, type LspContext } from './manager-context';
import { logServer, setState } from './manager-report';
import { cancelIdle, scheduleIdle } from './manager-stop';
import { fromServer } from './manager-messages';
import { messageIn, saidBy, present } from '../../common/unknown-values';

interface Exit {
  code: number | null;
  signal: NodeJS.Signals | null;
}

function reset(s: Session): void {
  s.stopping = false;
  s.reader = new MessageReader();
  s.awaitingInitialize = true;
  s.initializeId = null;
  s.progress.clear();
}

export async function start(ctx: LspContext, s: Session): Promise<void> {
  reset(s);
  let child: ChildProcessWithoutNullStreams;
  try {
    const childEnv = await ctx.env();
    if (!ctx.sessions.has(s.id)) return; // stopped while it started: nothing is left to run
    child = spawnServer(ctx.spawn, s.located, { cwd: s.folder, env: childEnv, platform: ctx.platform });
  } catch (err) {
    setState(ctx, s, 'error', `Could not start ${s.located.bin}: ${saidBy(err)}`);
    return;
  }
  s.child = child;
  setState(ctx, s, 'starting');
  listen(ctx, s, child);
  scheduleIdle(ctx, s);
}

/** A piece of what the server writes on its standard output. */
function received(ctx: LspContext, s: Session, child: ChildProcessWithoutNullStreams, chunk: Buffer): void {
  let messages: string[];
  try {
    messages = present(s.reader, 'message reader').push(chunk);
  } catch (err) {
    logServer(ctx, s, messageIn(err));
    if (s.child === child) child.kill();
    return;
  }
  for (const text of messages) fromServer(ctx, s, text);
}

function listen(ctx: LspContext, s: Session, child: ChildProcessWithoutNullStreams): void {
  child.stdout.on('data', (chunk: Buffer) => received(ctx, s, child, chunk));
  child.stderr.on('data', (chunk: Buffer) => logServer(ctx, s, chunk));
  // A server that died under a write reports it here, later: without a listener that is an uncaught exception.
  child.stdin.on('error', (err: Error) => logServer(ctx, s, `write failed: ${err.message}`));
  child.on('error', (err: Error) => {
    if (s.child !== child) return;
    setState(ctx, s, 'error', `Could not start ${s.located.bin}: ${err.message}`);
  });
  child.on('exit', (code: number | null, signal: NodeJS.Signals | null) => onExit(ctx, s, child, { code, signal }));
}

function onExit(ctx: LspContext, s: Session, child: ChildProcessWithoutNullStreams, { code, signal }: Exit): void {
  if (s.child !== child) return;
  const { clearTimer } = ctx;
  s.child = null;
  for (const t of s.killTimers || []) clearTimer(t);
  if (s.stopping) {
    ctx.sessions.delete(s.id);
    setState(ctx, s, 'stopped', s.stopReason || '');
    if (s.onStopped) s.onStopped();
    return;
  }
  const t = ctx.now();
  s.crashes = s.crashes.filter((at) => t - at < CRASH_WINDOW_MS);
  s.crashes.push(t);
  const why = signal ? `killed (${signal})` : `exited with code ${code}`;
  logServer(ctx, s, why);
  if (s.crashes.length < CRASH_LIMIT) {
    void start(ctx, s).then(() => setState(ctx, s, 'restarted', `The server ${why} and started again`));
  } else {
    cancelIdle(ctx, s);
    setState(ctx, s, 'error', `The server ${why} ${CRASH_LIMIT} times in a minute`);
  }
}
