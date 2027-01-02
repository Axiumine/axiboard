// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the agents run gives way to the rest of the computer. Several sessions at work can keep every core busy with
// tests and builds, and then the apps the user is in, Axiboard first, wait for their turn. A program with a low priority
// has every core that nobody else wants, and gives it up when somebody does. What it starts is low too: lowering the
// program of a session is enough for all of its commands.
//
// It is a priority, not a cap: the cores can still all be in use. macOS has no cap to give, and keeping a program on the
// slow cores (taskpolicy -b) stops it altogether while the computer is loaded.
//
// A terminal of the user is left alone, unless it runs a CLI they added (other-clis.ts), and so are the tasks. A
// priority cannot be raised again without being root, so a session keeps it until it ends.
import os from 'node:os';
import log from 'electron-log';
import { isShell } from '../../shared/src/other-cli';
import { codeOf, fieldsOf, messageOf } from '../common/unknown-values';
import { runThroughShell, type ShellResult, type ShellRun } from './shell-run';

interface LowPriorityDeps {
  /** os.setPriority: a nice value of 10 on macOS and Linux, the "below normal" class on Windows. */
  setPriority: (pid: number, priority: number) => void;
  log: { warn(message: string): void };
}

function createLowPriority({ setPriority, log: logger }: LowPriorityDeps) {
  /** Lower a program, with what it starts from now on. */
  function lower(pid: number): void {
    try {
      setPriority(pid, os.constants.priority.PRIORITY_BELOW_NORMAL);
    } catch (err) {
      // Nothing to say when it ended before it could be lowered (ESRCH), or was lower already, as nothing goes back up
      // (EACCES). Node keeps the system's own code in `info`.
      if (!['ESRCH', 'EACCES'].includes(String(codeOf(fieldsOf(err).info)))) logger.warn(`[priority] could not lower process ${pid}: ${messageOf(err)}`);
    }
  }

  /** The program of a session was started, or picked up after a restart of the app: `labels` are the session's (hc-engine.ts). */
  function sessionBegan(pid: number, { kind, otherCli }: Record<string, unknown>): void {
    if (!isShell({ isPlainTerminal: kind === 'terminal', otherCli })) lower(pid);
  }

  return { lower, sessionBegan };
}

const { lower, sessionBegan } = createLowPriority({ setPriority: os.setPriority, log });

/** runThroughShell for the stages and the checks of the software factory. */
const runAtLowPriority = (spec: ShellRun): Promise<ShellResult> => runThroughShell(spec, { started: lower });

export { createLowPriority, lower, runAtLowPriority, sessionBegan };
