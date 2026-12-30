// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// How a terminal is started in herdr-core, and what a start does when the connection fails under it.
//
// A call that a drop or a time-out cut may have been done: the core may have started the program, or attached
// it. Ending the session as lost then leaves a program that nobody holds, which runs until the next start of the
// app, and the next try starts another. So a start that is cut asks before it ends:
//   - A run carries a label of its own (RUN_LABEL). When the run is cut, the core's list is read once, after the
//     reconnection, and searched for that label. Found, the start goes on as if the answer had come, also for a
//     session that the user closed meanwhile (it is ended in the core). Not found, the program was never started:
//     the session ends as lost, as before.
//   - A terminal whose address is known, and whose first attach was cut, is attached again by the reconnection,
//     with the terminals that were attached.
// A program may also end before it is attached: the core then refuses the attach, and what it wrote is read from
// the core (hc-ended.ts). Until the start is over, an end that the core tells of waits, so that the output comes first.
// A start that fails in any other way ends as it did.

import { fieldsOf, messageOf } from '../common/unknown-values';
import { endAsInCore } from './hc-ended';
import type { HcLog, HcPty, TerminalRecord } from './hc-engine';

/** The label that tells one run from every other: nothing else reads the labels as a whole, they are read by name. */
export const RUN_LABEL = 'runId';

interface RunRecord {
  address: string;
  pid?: number;
}

/** What a start needs of the engine. */
interface Start {
  pty: HcPty;
  /** The label of the engine's terminals: the list that is searched is theirs. */
  app: string;
  /** The parameters of the run, made when it is sent (labels added right after the spawn go with it). */
  params: () => object;
  /** A call to the core: it waits for a reconnection that runs. */
  call: <T>(method: string, params?: object) => Promise<T>;
  /** The terminal is in the core, at this address: the engine keeps it. */
  started: (record: RunRecord) => void;
  /** Is the engine closed? Then nothing can be asked. */
  closing: () => boolean;
  /** An error of the start, as it can be shown. */
  show: (err: unknown) => unknown;
  log: HcLog;
}

/** The terminal the cut run left in the core, if there is one: asked once, when the connection is back. */
async function findRun({ pty, app, call, log }: Start): Promise<TerminalRecord | undefined> {
  try {
    const { terminals } = await call<{ terminals?: TerminalRecord[] }>('terminal.list', { labels: { app } });
    return (terminals || []).find((record) => record.labels?.[RUN_LABEL] === pty.labels[RUN_LABEL]);
  } catch (err) {
    log.warn?.(`[hc] could not look for a terminal that may have been started: ${messageOf(err)}`);
    return undefined;
  }
}

/** The answer of the run, or what a run that was cut left in the core. Throws the error of the run when there is nothing. */
async function runOrFind(start: Start): Promise<RunRecord> {
  try {
    return await start.call<RunRecord>('terminal.run', start.params());
  } catch (err) {
    if (!fieldsOf(err).sent || start.closing()) throw err;
    start.log.warn?.(`[hc] a terminal's start was cut (${messageOf(err)}): looking for it when the connection is back`);
    const found = await findRun(start);
    if (!found) throw err;
    return found;
  }
}

/** Was the attach of a terminal that is in the core cut by the connection? The reconnection attaches it again. */
function cutAttach(start: Start, err: unknown): boolean {
  const { kind } = fieldsOf(err);
  return !!start.pty.address && (kind === 'timeout' || kind === 'disconnected') && !start.closing();
}

/** Start the terminal: run it, then attach it. A failure ends it, or is left to the reconnection (see above). */
export async function startTerminal(start: Start): Promise<void> {
  const { pty } = start;
  pty._starting = true;
  try {
    await Promise.resolve();
    start.started(await runOrFind(start));
    if (pty._killWhenStarted) void pty.kill();
    await pty._attach({ history: 0 });
  } catch (err) {
    if (cutAttach(start, err)) {
      start.log.warn?.(`[hc] the attach of ${pty.address} was cut: it is attached again after the reconnection`);
      pty._wasAttached = true;
      // Over meanwhile or not, the reconnection finds out, and reads what it wrote.
      pty._heldEnd = null;
      return;
    }
    if (fieldsOf(err).kind === 'finished' && (await endAsInCore(pty))) return;
    const shown = start.show(err);
    start.log.error?.('[hc] could not start a terminal', shown);
    pty._failStart(shown);
  } finally {
    pty._started();
  }
}
