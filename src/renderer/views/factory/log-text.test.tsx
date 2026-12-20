// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { describe, expect, test, vi } from 'vitest';
import type { FileAnswer } from '../../../../shared/src/factory-log-text';
import { FILE_NOTES, LOG_EMPTY, LOG_POLL_MS, LOG_TAIL_CHARS, LOG_WAITING, liveLogName, liveLogText, logTail, readLiveLog } from '../../../../shared/src/factory-log-text';

describe('liveLogName', () => {
  const names = ['intake.log', 'spec.log', 'build.log', 'round-1/review-code.log', 'round-1/review-security.log', 'round-2/review-code.log', 'approve.log', 'spec.md'];

  test('a stage that writes no log has none to follow', () => {
    expect(liveLogName(names, 'queued', 1)).toBeNull();
    expect(liveLogName(names, 'pr-ready', 1)).toBeNull();
  });

  test('follows the newest log the job has reached', () => {
    expect(liveLogName(names, 'intake', 1)).toBe('intake.log');
    expect(liveLogName(names, 'spec', 1)).toBe('spec.log');
    expect(liveLogName(names, 'build', 1)).toBe('build.log');
    expect(liveLogName(names, 'gate', 1)).toBe('build.log');
    expect(liveLogName(names, 'review', 1)).toBe('round-1/review-security.log');
    expect(liveLogName(names, 'review', 2)).toBe('round-2/review-code.log');
    expect(liveLogName(names, 'approve', 2)).toBe('approve.log');
    expect(liveLogName(names, 'merging', 2)).toBe('approve.log');
  });

  test('never one of a stage the job has not reached, nor of another round', () => {
    expect(liveLogName(names, 'build', 3)).toBe('build.log');
    expect(liveLogName(names, 'review', 3)).toBe('build.log');
    expect(liveLogName(['approve.log', 'intake.log'], 'build', 2)).toBe('intake.log');
  });

  test('none when no log is there yet', () => {
    expect(liveLogName(['item.md'], 'build', 1)).toBeNull();
    expect(liveLogName([], 'intake', 1)).toBeNull();
  });
});

describe('logTail of the other providers', () => {
  const lines = (...events: object[]): string => events.map(one => JSON.stringify(one)).join('\n');

  test('Codex: the messages of the model and the commands it runs, once each; its thread, turns and reasoning say nothing', () => {
    const text = lines(
      { type: 'thread.started', thread_id: 't' },
      { type: 'turn.started' },
      { type: 'item.completed', item: { type: 'reasoning', text: 'thinking' } },
      { type: 'item.started', item: { type: 'command_execution', command: 'npm test', status: 'in_progress' } },
      { type: 'item.completed', item: { type: 'command_execution', command: 'npm test', aggregated_output: 'ok', exit_code: 0 } },
      { type: 'item.completed', item: { type: 'agent_message', text: 'Fixed it.\nSecond line.' } },
      { type: 'turn.completed', usage: {} },
    );
    expect(logTail(text)).toEqual(['> Shell: npm test', 'Fixed it.', 'Second line.']);
  });

  test('Codex: a failed turn and an error are told, a command with no text or a message with none say nothing, and the lines are cut', () => {
    expect(logTail(lines({ type: 'turn.failed', error: { message: 'Quota exceeded.' } }, { type: 'error', message: 'Reconnecting' }))).toEqual(['Error: Quota exceeded.', 'Error: Reconnecting']);
    expect(logTail(lines({ type: 'turn.failed' }, { type: 'item.started', item: { type: 'command_execution' } }, { type: 'item.completed', item: { type: 'agent_message' } }))).toEqual(['Error: The turn failed.', '> Shell']);
    expect(logTail(lines({ type: 'item.started', item: { type: 'command_execution', command: 'x'.repeat(500) } }))[0]).toBe(`> Shell: ${'x'.repeat(191)}…`);
  });

  test('OpenCode: the text of each step and the tools it calls, with their input; steps and finishes say nothing', () => {
    const text = lines(
      { type: 'step_start', part: {} },
      { type: 'text', part: { text: 'Looking at the files.' } },
      { type: 'tool_use', part: { tool: 'read', state: { status: 'completed', input: { filePath: 'a.ts' } } } },
      { type: 'tool_use', part: { tool: 'glob' } },
      { type: 'step_finish', part: { cost: 0, tokens: {} } },
      { type: 'text', part: {} },
      { type: 'error', error: { message: 'free limit' } },
    );
    expect(logTail(text)).toEqual(['Looking at the files.', '> read {"filePath":"a.ts"}', '> glob', 'Error: free limit']);
  });

  test('a type of event that is the name of something every object has says nothing', () => {
    expect(logTail(lines({ type: 'constructor' }, { type: 'toString' }, { type: '__proto__' }))).toEqual([]);
  });

  test('an error event with no message says it plainly', () => {
    expect(logTail(lines({ type: 'error' }))).toEqual(['Error: The run failed.']);
  });
});

describe('logTail', () => {
  const event = (value: unknown): string => JSON.stringify(value);

  test('turns the stream into its text, its tool calls and its result', () => {
    const text = [
      event({ type: 'system', subtype: 'init' }),
      event({ type: 'assistant', message: { content: [{ type: 'text', text: 'Reading the code.\nThen editing.' }, { type: 'tool_use', name: 'Read', input: { file_path: 'a.ts' } }, { type: 'thinking' }, 'odd'] } }),
      event({ type: 'user', message: { content: [] } }),
      event({ type: 'result', result: 'Done.' }),
    ].join('\n');
    expect(logTail(text)).toEqual(['Reading the code.', 'Then editing.', '> Read {"file_path":"a.ts"}', 'Result: Done.']);
  });

  test('a line that is not an event is shown as it is, and a blank one is dropped', () => {
    expect(logTail('npm ci\n\n  \n[1,2]\n"text"\nnot { json')).toEqual(['npm ci', '[1,2]', '"text"', 'not { json']);
  });

  test('events with no shape of ours say nothing', () => {
    const text = [
      event({ type: 'assistant' }),
      event({ type: 'assistant', message: 'x' }),
      event({ type: 'assistant', message: { content: 'x' } }),
      event({ type: 'result', result: 5 }),
      event({ type: 'assistant', message: { content: [{ type: 'tool_use', name: 'Bash' }] } }),
    ].join('\n');
    expect(logTail(text)).toEqual(['> Bash']);
  });

  test('a long line is cut', () => {
    const [line] = logTail('x'.repeat(500));
    expect(line).toBe(`${'x'.repeat(400)}…`);
    const [call = ''] = logTail(event({ type: 'assistant', message: { content: [{ type: 'tool_use', name: 'Bash', input: { command: 'y'.repeat(500) } }] } }));
    expect(call.endsWith('…')).toBe(true);
    expect(call).toHaveLength(201);
    expect(logTail(event({ type: 'result', result: 'z'.repeat(500) }))[0]).toBe(`Result: ${'z'.repeat(400)}…`);
  });

  test('keeps the last lines only, and reads only the end of a huge log', () => {
    const lines = Array.from({ length: 1000 }, (_unused, index) => `line ${index}`);
    const tail = logTail(lines.join('\n'));
    expect(tail).toHaveLength(200);
    expect(tail[0]).toBe('line 800');
    expect(tail.at(-1)).toBe('line 999');
    expect(logTail(lines.join('\n'), 3)).toEqual(['line 997', 'line 998', 'line 999']);
    expect(logTail('')).toEqual([]);
  });
});

describe('events that carry less than they should', () => {
  test('a Codex item event with no item, an OpenCode text with no part and an event of a type nobody reads, or of none, say nothing', () => {
    const raw = [{ type: 'item.started' }, { type: 'text' }, { type: 'step_start' }, { type: 5 }].map(one => JSON.stringify(one)).join('\n');
    expect(logTail(raw)).toEqual([]);
  });
});

describe('the live log box', () => {
  test('says "No output yet." for an empty log and waits for the first read', () => {
    expect(liveLogText('')).toBe(LOG_EMPTY);
    expect(liveLogText(null)).toBe(LOG_WAITING);
    expect(liveLogText('> Edit')).toBe('> Edit');
    expect([LOG_EMPTY, LOG_WAITING, LOG_POLL_MS, LOG_TAIL_CHARS]).toEqual(['No output yet.', 'Waiting for output…', 3000, 60000]);
    expect(FILE_NOTES.loading).toBe('Loading…');
  });
});

describe('readLiveLog', () => {
  const job = { stage: 'build' as const, round: 1 };
  const line = JSON.stringify({ type: 'assistant', message: { content: [{ type: 'text', text: 'Working' }] } });
  const alive = () => true;
  /** A computer that answers the names with `names` and any file with `file`. */
  const computer = (names: FileAnswer, file: FileAnswer) => vi.fn((name: string) => Promise.resolve(name === '' ? names : file));
  const listing = { names: ['spec.log', 'build.log'], text: null };

  test('reads the names, then the end of the log of the stage', async () => {
    const read = computer(listing, { names: [], text: `${line}\n` });
    expect(await readLiveLog(read, job, alive, 500)).toBe('Working');
    expect(read.mock.calls).toEqual([[''], ['build.log', 500]]);
  });

  test('is empty when the stage has no log yet or the log has no text', async () => {
    expect(await readLiveLog(computer({ names: ['spec.md'], text: null }, listing), job, alive)).toBe('');
    expect(await readLiveLog(computer(listing, { names: [], text: null }), job, alive)).toBe('');
  });

  test('leaves what is kept when a read fails or comes after the view went', async () => {
    expect(await readLiveLog(computer({ error: 'no' }, listing), job, alive)).toBeUndefined();
    expect(await readLiveLog(computer(listing, listing), job, () => false)).toBeUndefined();
    expect(await readLiveLog(computer(listing, { error: 'gone' }), job, alive)).toBeUndefined();
    let calls = 0;
    expect(await readLiveLog(computer(listing, listing), job, () => ++calls < 2)).toBeUndefined();
  });
});
