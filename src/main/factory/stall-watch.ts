// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// stall-watch.ts: sees when a run of a stage goes nowhere: it printed nothing for a long time while no tool of it was running, or it makes the same
// call again and again and gets the same failure. It reads the JSON lines of the CLI as they come. A command that takes long (a
// test suite) is no stall: the clock stands still while a call is open, and the time limit of the stage holds it. OpenCode says a
// call only when it has ended, so for its builder the clock stands still from the start of a step of the model to its end.
import { createLineSplitter, isDict } from './stage-stream';
import type { Dict } from './stage-stream';
import { isList } from '../../common/unknown-values';

/** The same failing call this many times in a row is a loop. */
const MAX_REPEATS = 6;

/** A call that starts, or one that ended. */
interface Call {
  id: string;
  /** What is called and with what, for a call that starts. */
  key?: string;
  failed?: boolean;
  /** A step of OpenCode that begins or ends: it holds the clock, and is no call that could repeat. */
  step?: 'start' | 'end';
}

interface StallWatch {
  push: (chunk: string) => void;
  end: () => void;
}

interface WatchSpec {
  ms: number;
  /** Called once, with why. */
  onStall: (why: string) => void;
  /** An open step of OpenCode holds the clock (its builder, whose commands may be long). */
  holdSteps?: boolean;
}

const textOf = (value: unknown): string => (typeof value === 'string' ? value : '');

/** The calls in a message of Claude Code: a tool that is used, or its result. */
function claudeCalls(event: Dict): Call[] {
  const message = isDict(event.message) ? event.message : {};
  return (isList(message.content) ? message.content : []).filter(isDict).flatMap((part): Call[] => {
    if (part.type === 'tool_use') return [{ id: textOf(part.id), key: `${textOf(part.name)} ${JSON.stringify(part.input)}` }];
    return part.type === 'tool_result' ? [{ id: textOf(part.tool_use_id), failed: part.is_error === true }] : [];
  });
}

/** The call in an event of Codex: a command that starts, or one that ended. */
function codexCalls(event: Dict): Call[] {
  const item = isDict(event.item) ? event.item : null;
  if (item?.type !== 'command_execution') return [];
  const id = textOf(item.id);
  return event.type === 'item.started' ? [{ id, key: textOf(item.command) }] : [{ id, failed: item.status === 'failed' || (typeof item.exit_code === 'number' && item.exit_code !== 0) }];
}

/** The call or the step in an event of OpenCode: a tool is said once, when it has ended. */
function opencodeCalls(event: Dict): Call[] {
  if (event.type === 'step_start') return [{ id: 'step', step: 'start' }];
  if (event.type === 'step_finish') return [{ id: 'step', step: 'end' }];
  const part = isDict(event.part) ? event.part : {};
  const state = isDict(part.state) ? part.state : {};
  const id = textOf(part.id);
  return [
    { id, key: `${textOf(part.tool)} ${JSON.stringify(state.input)}` },
    { id, failed: state.status === 'error' },
  ];
}

/** The calls a line of the stream starts or ends; none for a line that is not JSON. */
function callsOf(line: string): Call[] {
  try {
    const event: unknown = JSON.parse(line);
    if (!isDict(event)) return [];
    if (event.type === 'step_start' || event.type === 'step_finish' || event.type === 'tool_use') return opencodeCalls(event);
    return typeof event.type === 'string' && event.type.startsWith('item.') ? codexCalls(event) : claudeCalls(event);
  } catch {
    return [];
  }
}

function createStallWatch({ ms, onStall, holdSteps = false }: WatchSpec): StallWatch {
  const open = new Map<string, string>();
  let timer: ReturnType<typeof setTimeout> | undefined;
  let last = '';
  let repeats = 0;
  let stalled = false;
  const stop = (): void => {
    clearTimeout(timer);
  };
  const stall = (why: string): void => {
    stalled = true;
    stop();
    onStall(why);
  };
  const arm = (): void => {
    stop();
    if (!stalled && open.size === 0)
      timer = setTimeout(() => {
        stall(`said nothing for ${Math.round(ms / 60_000)} minutes`);
      }, ms);
  };
  const ended = (key: string, failed: boolean): void => {
    repeats = failed && key === last ? repeats + 1 : Number(failed);
    last = failed ? key : '';
    if (!stalled && repeats === MAX_REPEATS) stall(`made the same failing call ${MAX_REPEATS} times`);
  };
  const take = (call: Call): void => {
    if (call.step !== undefined) {
      if (call.step === 'start' && holdSteps) open.set(call.id, '');
      else open.delete(call.id);
    } else if (call.key !== undefined) open.set(call.id, call.key);
    else {
      ended(open.get(call.id) ?? '', call.failed === true);
      open.delete(call.id);
    }
  };
  const lines = createLineSplitter((line) => {
    callsOf(line).forEach(take);
  });
  arm();
  return {
    push: (chunk) => {
      lines.push(chunk);
      arm();
    },
    end: stop,
  };
}

export { MAX_REPEATS, createStallWatch };
