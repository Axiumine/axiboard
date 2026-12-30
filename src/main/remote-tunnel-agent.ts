// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A tunnel's agent process (cloudflared, ngrok), kept running while wanted (remote-tunnels.ts).

import { messageOf } from '../common/unknown-values';

export interface AgentState {
  running: boolean;
  url: string | null;
  error: string | null;
}
/** What an agent's output line means: { url } once published, { error } on a complaint, { refused } when its token was turned down. */
export interface ParseResult {
  url?: string | null;
  error?: string | null;
  refused?: boolean;
}
interface OutputStream {
  on(event: 'data', listener: (chunk: Buffer | string) => void): unknown;
}
/** The part of a child process the supervisor uses. */
interface AgentProcess {
  /** Undefined while the process did not start. */
  pid?: number;
  /** Null when the process could not be started far enough to have pipes. */
  stdout: OutputStream | null;
  stderr: OutputStream | null;
  on(event: 'error', listener: (err: Error) => void): unknown;
  on(event: 'exit', listener: (code: number | null, signal: string | null) => void): unknown;
  kill(): unknown;
}
export type Spawn = (bin: string, args: string[], options: { env: NodeJS.ProcessEnv; stdio: string[] }) => AgentProcess;
export interface CommandSpec {
  bin: string;
  args: string[];
  env?: Record<string, string>;
}
export interface Supervisor {
  start(): void;
  stop(): void;
  restart(): void;
  reset(): void;
  state(): AgentState;
}
export interface Logger {
  info(message: string): void;
  warn(message: string): void;
}
/** Calls `onLine` with each whole line an agent prints, however its chunks cut them. */
function lineReader(onLine: (line: string) => void): (chunk: Buffer | string) => void {
  let rest = '';
  return (chunk) => {
    const text = rest + chunk.toString();
    const end = text.lastIndexOf('\n') + 1;
    rest = text.slice(end);
    for (const line of text.slice(0, end).split('\n')) if (line.trim()) onLine(line);
  };
}

/** What runAgent tells its caller: a line of output, the end of the process (or that it never began), and a fault of a process that runs. */
interface AgentEvents {
  onLine: (line: string) => void;
  onEnd: (proc: AgentProcess | null, patch: Partial<AgentState>, how: string) => void;
  onError: (message: string) => void;
}

/** Start an agent and follow it. Throws what `spawn` throws. */
function runAgent(spawn: Spawn, spec: CommandSpec, { onLine, onEnd, onError }: AgentEvents): AgentProcess {
  const proc = spawn(spec.bin, spec.args, { env: { ...process.env, ...spec.env }, stdio: ['ignore', 'pipe', 'pipe'] });
  proc.stdout?.on('data', lineReader(onLine));
  proc.stderr?.on('data', lineReader(onLine));
  proc.on('error', (err: Error) => {
    // A process that never started has no pid, and no exit follows its error.
    if (proc.pid === undefined) onEnd(proc, { error: err.message }, 'could not be started');
    else onError(err.message);
  });
  proc.on('exit', (code: number | null, signal: string | null) => onEnd(proc, {}, `exited (${signal || code})`));
  return proc;
}

/** What a start came to: the process, or the message that says why there is none; null when it is no longer wanted or its failure was told to `onEnd`. */
type Started = { proc: AgentProcess; error?: undefined } | { proc: null; error: string } | null;

/** Asks for the command (it may take a while, to open a token) and starts the agent, unless `stale()` says it is no longer wanted. */
async function startAgent(command: () => CommandSpec | Promise<CommandSpec>, spawn: Spawn, events: AgentEvents, stale: () => boolean): Promise<Started> {
  let spec: CommandSpec;
  try {
    spec = await command();
  } catch (err) {
    return stale() ? null : { proc: null, error: messageOf(err) };
  }
  if (stale()) return null;
  try {
    return { proc: runAgent(spawn, spec, events) };
  } catch (err) {
    events.onEnd(null, { error: messageOf(err) }, 'could not be started');
    return null;
  }
}

interface Supervised {
  name: string;
  spawn: Spawn;
  command: () => CommandSpec | Promise<CommandSpec>;
  parse: (line: string) => ParseResult | null;
  log: Logger;
  onChange: () => void;
  restartDelaysMs: number[];
}

/** What is known of the one process. */
interface Agent extends Supervised {
  child: AgentProcess | null;
  timer: ReturnType<typeof setTimeout> | undefined;
  wanted: boolean;
  /** Counts the starts and the stops: a start that finds it changed while it waited for its command is no longer wanted. */
  attempt: number;
  failures: number;
  refused: boolean;
  state: AgentState;
}

function set(agent: Agent, patch: Partial<AgentState>): void {
  agent.state = { ...agent.state, ...patch };
  agent.onChange();
}

/** The agent is gone: it exited, or it never started. Say so, and start it again after the back-off. */
function ended(agent: Agent, proc: AgentProcess | null, { patch, how }: { patch: Partial<AgentState>; how: string }): void {
  if (agent.child !== proc) return;
  agent.child = null;
  set(agent, { running: false, url: null, ...patch });
  if (!agent.wanted || agent.refused) return;
  const delays = agent.restartDelaysMs;
  // nosemgrep: ajinabraham.njsscan.eval.eval_node.eval_nodejs -- setTimeout takes a function here, not text to run
  const delay = delays[Math.min(agent.failures, delays.length - 1)];
  agent.failures += 1;
  agent.log.warn(`[tunnel] ${agent.name} ${how}, starting it again in ${String(delay)} ms`);
  agent.timer = setTimeout(() => {
    launch(agent);
  }, delay);
}

function onLine(agent: Agent, line: string): void {
  const found = agent.parse(line);
  if (!found) return;
  if (found.url) agent.failures = 0;
  if (found.refused) agent.refused = true;
  const patch = { ...found };
  delete patch.refused;
  set(agent, patch);
}

async function begin(agent: Agent, mine: number): Promise<void> {
  const events: AgentEvents = {
    onLine: (line) => {
      onLine(agent, line);
    },
    onEnd: (proc, patch, how) => {
      ended(agent, proc, { patch, how });
    },
    onError: (error) => {
      set(agent, { error });
    },
  };
  const started = await startAgent(agent.command, agent.spawn, events, () => mine !== agent.attempt);
  if (started === null) return;
  agent.child = started.proc;
  set(agent, started.proc ? { running: true, url: null } : { running: false, url: null, error: started.error });
}

function launch(agent: Agent): void {
  agent.timer = undefined;
  agent.attempt += 1;
  void begin(agent, agent.attempt);
}

function halt(agent: Agent): void {
  agent.wanted = false;
  agent.attempt += 1;
  clearTimeout(agent.timer);
  agent.timer = undefined;
  const proc = agent.child;
  agent.child = null;
  if (proc) proc.kill();
  set(agent, { running: false, url: null });
}

/**
 * One agent process, kept running while wanted. `command()` gives what to run
 * (or throws a message to show; it may take a while, to open a token), and `parse(line)` turns its output into
 * { url } once it publishes and { error } when it complains; { refused: true }
 * too when its token was turned down, and then it is not started again until
 * its settings change or access is turned on again.
 */
export function supervise(options: Supervised): Supervisor {
  const agent: Agent = {
    ...options,
    child: null,
    timer: undefined,
    wanted: false,
    attempt: 0,
    failures: 0,
    refused: false,
    state: { running: false, url: null, error: null },
  };
  return {
    start() {
      agent.wanted = true;
      agent.refused = false;
      if (!agent.child && !agent.timer) launch(agent);
    },
    stop() {
      halt(agent);
    },
    /** Start again, e.g. after its settings changed. */
    restart() {
      this.stop();
      this.start();
    },
    reset() {
      agent.failures = 0;
      agent.refused = false;
      set(agent, { error: null });
    },
    state: () => agent.state,
  };
}
