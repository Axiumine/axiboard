// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// @ts-check
'use strict';
// A conversation of each CLI, shaped as the readers' own tests write them, and
// what a later version of that CLI could add to it: fields, content blocks and
// records nobody knows yet. All of it is made the same way at every run.

/** What a tool was called with is the model's text, not the CLI's format: a key in it is data. */
const DATA = new Set(['input', 'arguments', 'changes']);
/** The keys that hold a list of content blocks. */
const BLOCKS = new Set(['content', 'output', 'summary']);

/**
 * @param {unknown} value
 * @returns {value is Record<string, unknown>}
 */
const isObject = (value) => typeof value === 'object' && value !== null && !Array.isArray(value);

/**
 * @param {unknown} value
 * @returns {value is unknown[]}
 */
const isList = (value) => Array.isArray(value);

/** @param {Record<string, unknown>} value */
const withFields = (value) => ({
  x_future_first: 'first of the object',
  ...Object.fromEntries(Object.entries(value).map(([key, inner]) => [key, DATA.has(key) ? inner : addFields(inner)])),
  x_future_number: 7,
  x_future_nested: { type: 'tool_use', text: 'not the text', list: [null, false] },
});

/**
 * The same value with unknown fields in every object of it.
 * @param {unknown} value
 * @returns {unknown}
 */
function addFields(value) {
  if (isList(value)) return value.map(addFields);
  return isObject(value) ? withFields(value) : value;
}

/** A block of a later version, with the fields the known ones have: only its type says it is not one of them. */
const block = () => ({
  type: 'future_block',
  id: 'future-id',
  tool_use_id: 'future-id',
  name: 'Future',
  text: 'Exit code: 1 [Request interrupted by user]',
  thinking: 'future thought',
  content: 'future content',
  source: { type: 'base64', data: 'QUJD', media_type: 'image/png' },
});

/** @param {unknown[]} list */
const between = (list) => [...list.flatMap((part) => [block(), part]), block()];

/**
 * Codex says who wrote each part of a message: a part of a later version comes with its kind.
 * @param {Record<string, unknown>} object
 */
function withKinds(object) {
  const passed = object.internal_chat_message_metadata_passthrough;
  if (!isObject(passed) || !isList(passed.content_item_kinds)) return object;
  const content_item_kinds = between(passed.content_item_kinds).map((kind) => (typeof kind === 'string' ? kind : 'future.kind'));
  return { ...object, internal_chat_message_metadata_passthrough: { ...passed, content_item_kinds } };
}

/**
 * The same value with unknown blocks around every block of every content.
 * @param {unknown} value
 * @returns {unknown}
 */
function addBlocks(value) {
  if (isList(value)) return value.map(addBlocks);
  if (!isObject(value)) return value;
  const object = Object.fromEntries(
    Object.entries(value).map(([key, inner]) => {
      if (DATA.has(key)) return [key, inner];
      const done = addBlocks(inner);
      return [key, BLOCKS.has(key) && isList(done) ? between(done) : done];
    }),
  );
  return withKinds(object);
}

/**
 * The record a new one is written next to: it takes its time from it.
 * @typedef {Record<string, unknown>} Near
 */

/**
 * `records` with one of `unknown` before each and after the last, each kind in turn.
 * @param {Near[]} records
 * @param {((near: Near) => object)[]} unknown
 */
function addRecords(records, unknown) {
  const between = records.flatMap((record, place) => [...unknown.filter((_one, i) => i === place % unknown.length).map((one) => one(record)), record]);
  return [...between, ...records.slice(-1).flatMap((last) => unknown.map((one) => one(last)))];
}

const START = Date.parse('2026-12-01T10:00:00.000Z');
/** @param {number} seconds */
const at = (seconds) => new Date(START + seconds * 1000).toISOString();

// --- Claude Code ---

const usage = { input_tokens: 100, output_tokens: 20, cache_read_input_tokens: 300, cache_creation_input_tokens: 40 };
/**
 * @param {number} n
 * @param {string} id
 * @param {object} content
 * @param {object} [more]
 */
const answered = (n, id, content, more) => ({
  type: 'assistant',
  uuid: `a${n}`,
  timestamp: at(n),
  message: { id, role: 'assistant', model: 'claude-opus-4-5', usage, content: [content], ...more },
});
/**
 * @param {number} n
 * @param {string} id
 * @param {unknown} content
 * @param {object} [more]
 */
const returned = (n, id, content, more) => ({
  type: 'user',
  uuid: `r${n}`,
  timestamp: at(n),
  message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: id, content, ...more }] },
});
/**
 * @param {string} id
 * @param {string} name
 * @param {object} input
 */
const used = (id, name, input) => ({ type: 'tool_use', id, name, input });

const claude = [
  { type: 'user', uuid: 'u1', promptId: 'p1', timestamp: at(0), origin: { kind: 'human' }, message: { role: 'user', content: 'Fix the parser' } },
  answered(1, 'm1', { type: 'thinking', thinking: 'Look first' }),
  answered(2, 'm1', { type: 'text', text: 'Let me look' }),
  answered(3, 'm1', used('t1', 'Bash', { command: 'ls' })),
  returned(4, 't1', 'parser.ts'),
  answered(5, 'm2', used('t2', 'Read', { file_path: '/Users/demo/app/parser.ts' })),
  returned(6, 't2', [
    { type: 'text', text: 'export {}' },
    { type: 'image', source: { type: 'base64', media_type: 'image/png', data: 'QUJD' } },
  ]),
  answered(7, 'm3', used('t3', 'Edit', { file_path: '/Users/demo/app/parser.ts', old_string: 'a', new_string: 'b' })),
  returned(8, 't3', [{ type: 'text', text: "The user doesn't want to proceed with this tool use." }], { is_error: true }),
  { type: 'attachment', timestamp: at(9), attachment: { type: 'queued_command', prompt: 'Run the tests too', origin: { kind: 'human' }, source_uuid: 'q1' } },
  { type: 'system', subtype: 'turn_duration', timestamp: at(10), durationMs: 9000 },
  answered(11, 'm4', { type: 'text', text: 'All tests pass' }, { stop_reason: 'end_turn' }),
];

/** @type {((near: Near) => object)[]} */
const claudeUnknown = [
  (near) => ({ type: 'future-record', uuid: 'f1', timestamp: near.timestamp, data: { type: 'tool_use', text: 'future', usage: { input_tokens: 9 } } }),
  (near) => ({ type: 'system', subtype: 'future_subtype', uuid: 'f2', timestamp: near.timestamp, content: 'future notice' }),
  // Claude Code writes a line for each block of an answer, each with the answer's id and tokens.
  (near) => (near.type === 'assistant' && isObject(near.message) ? { ...near, uuid: `${String(near.uuid)}-future`, message: { ...near.message, content: [block()] } } : { type: 'future-answer', timestamp: near.timestamp }),
];

// --- Codex ---

/**
 * @param {number} n
 * @param {object} payload
 */
const item = (n, payload) => ({ timestamp: at(n), type: 'response_item', payload });
/**
 * @param {number} n
 * @param {object} payload
 */
const event = (n, payload) => ({ timestamp: at(n), type: 'event_msg', payload });
/**
 * @param {number} n
 * @param {string} role
 * @param {string} text
 * @param {object} [more]
 */
const message = (n, role, text, more) => item(n, { type: 'message', role, content: [{ type: role === 'user' ? 'input_text' : 'output_text', text }], ...more });
/**
 * @param {number} n
 * @param {string} id
 * @param {string} name
 * @param {object} args
 */
const asked = (n, id, name, args) => item(n, { type: 'function_call', call_id: id, name, arguments: JSON.stringify(args) });
/**
 * @param {number} n
 * @param {string} id
 * @param {unknown} output
 */
const output = (n, id, output) => item(n, { type: 'function_call_output', call_id: id, output });

const codex = [
  { timestamp: at(0), type: 'session_meta', payload: { id: 's', cwd: '/Users/demo/app' } },
  { timestamp: at(0), type: 'turn_context', payload: { model: 'gpt-5.4' } },
  event(0, { type: 'task_started' }),
  message(0, 'developer', '<skills_instructions>'),
  message(1, 'user', 'Fix the parser', { internal_chat_message_metadata_passthrough: { content_item_kinds: ['user.text'] } }),
  item(2, { type: 'reasoning', summary: [{ type: 'summary_text', text: 'Checking the parser' }] }),
  message(3, 'assistant', 'Let me look', { id: 'msg1' }),
  asked(4, 'c1', 'shell', { command: ['bash', '-lc', 'ls'] }),
  output(5, 'c1', 'Exit code: 0\nparser.ts'),
  asked(6, 'c2', 'exec_command', { cmd: 'make' }),
  output(7, 'c2', [{ type: 'input_text', text: 'Exit code: 0\nbuilt' }]),
  item(8, { type: 'custom_tool_call', call_id: 'c3', name: 'apply_patch', input: '*** Update File: parser.ts' }),
  item(9, { type: 'custom_tool_call_output', call_id: 'c3', output: 'Done' }),
  asked(10, 'c4', 'shell', { command: 'npm test' }),
  event(11, { type: 'item_completed', item: { type: 'CommandExecution', id: 'c4', command: 'npm test', exit_code: 0, aggregated_output: 'ok', duration: { secs: 1 } } }),
  output(12, 'c4', 'cut'),
  event(13, { type: 'item_completed', item: { type: 'McpToolCall', id: 'i5', server: 'demo', tool: 'read', result: { content: [{ type: 'text', text: 'read' }] } } }),
  event(14, { type: 'token_count', info: { model_context_window: 272000, total_token_usage: { input_tokens: 500, output_tokens: 40 }, last_token_usage: { input_tokens: 500, output_tokens: 40, total_tokens: 540 } } }),
  message(15, 'assistant', 'All tests pass', { id: 'msg2' }),
  event(16, { type: 'task_complete' }),
];

/** @type {((near: Near) => object)[]} */
const codexUnknown = [
  (near) => ({ timestamp: near.timestamp, type: 'future_record', payload: { type: 'message', role: 'assistant', content: [{ type: 'output_text', text: 'future' }] } }),
  (near) => ({ timestamp: near.timestamp, type: 'response_item', payload: { type: 'future_call_output', call_id: 'c1', output: 'Exit code: 1', content: 'future' } }),
  (near) => ({ timestamp: near.timestamp, type: 'event_msg', payload: { type: 'future_event', info: { total_token_usage: { input_tokens: 9 } } } }),
];

// --- OpenCode ---

/**
 * @param {number} n
 * @param {string} type
 * @param {object} data
 */
const row = (n, type, data) => ({ id: `row${n}`, type, seq: n, time_created: START + n * 1000, data });
/**
 * @param {string} id
 * @param {string} name
 * @param {object} state
 */
const tool = (id, name, state) => ({ type: 'tool', id, name, state, time: { created: START + 2000, completed: START + 3000 } });

const opencode = [
  row(0, 'user', { text: 'Fix the parser' }),
  row(1, 'assistant', {
    model: { id: 'gpt-5.4' },
    cost: 0.02,
    tokens: { input: 500, output: 40, reasoning: 5, cache: { read: 30, write: 10 } },
    time: { created: START + 1000, completed: START + 4000 },
    content: [
      { type: 'reasoning', text: 'Look first' },
      { type: 'text', text: 'Let me look' },
      tool('p1', 'bash', { status: 'completed', input: { command: 'ls' }, content: [{ type: 'text', text: 'parser.ts' }] }),
      tool('p2', 'edit', { status: 'error', input: { filePath: '/Users/demo/app/parser.ts' }, content: [], error: { message: 'no match' } }),
    ],
  }),
  row(2, 'shell', { shellID: 'sh1', command: 'make', status: 'completed', exit: 0, output: 'built' }),
  row(3, 'assistant', { content: [{ type: 'text', text: 'All tests pass' }], time: { completed: START + 5000 } }),
];

/** @type {((near: Near) => object)[]} */
const opencodeUnknown = [(near) => ({ ...near, id: 'future-row', type: 'future_row', data: { text: 'future', content: [{ type: 'text', text: 'future' }] } })];

module.exports = {
  START,
  addFields,
  addBlocks,
  addRecords,
  transcripts: {
    claude: { records: claude, unknown: claudeUnknown },
    codex: { records: codex, unknown: codexUnknown },
    opencode: { records: opencode, unknown: opencodeUnknown },
  },
};
