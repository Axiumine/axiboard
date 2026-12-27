// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The rollout files of Codex that test/harness-codex*.test.js reads.
const srcPaths = require('../../testing/paths');
const fs = require('fs');
const os = require('os');
const path = require('path');

const codex = require(srcPaths.file('harnesses/codex'));

// A rollout in the shape codex actually writes. Both event families are present
// because real transcripts carry both: `response_item` messages hold the text,
// and older codex versions ALSO emit `event_msg` copies of the same turns.
function rollout({ cwd, turns, meta }) {
  const lines = [
    { timestamp: '2026-08-26T10:00:00.000Z', type: 'session_meta', payload: { session_id: 'lineage-root', id: 'lineage-root', cwd, cli_version: '0.149.1', ...meta } },
    { timestamp: '2026-08-26T10:00:00.100Z', type: 'event_msg', payload: { type: 'task_started', turn_id: 't1' } },
    { timestamp: '2026-08-26T10:00:01.000Z', type: 'response_item', payload: { type: 'message', role: 'developer', content: [{ type: 'text', text: '<skills_instructions>…' }] } },
    { timestamp: '2026-08-26T10:00:01.100Z', type: 'response_item', payload: { type: 'message', role: 'user', content: [{ type: 'text', text: '<environment_context>\n  <cwd>' + cwd + '</cwd>\n</environment_context>' }] } },
  ];
  let t = 2;
  for (const [role, text] of turns) {
    lines.push({ timestamp: `2026-08-26T10:00:${String(t++).padStart(2, '0')}.000Z`, type: 'response_item', payload: { type: 'message', role, content: [{ type: 'text', text }] } });
    // The duplicate event_msg copy that must NOT be double-counted.
    lines.push({ timestamp: `2026-08-26T10:00:${String(t++).padStart(2, '0')}.000Z`, type: 'event_msg', payload: { type: role === 'user' ? 'user_message' : 'agent_message', message: text } });
  }
  return lines.map((l) => JSON.stringify(l)).join('\n') + '\n';
}

function withFixture(files, fn) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'codex-fixture-'));
  try {
    for (const [name, body] of Object.entries(files)) {
      fs.writeFileSync(path.join(dir, name), body, 'utf8');
    }
    return fn(dir);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

const ID = '01a03f6c-fdf9-7c83-86e3-c388f81d765c';
const NAME = `rollout-2026-08-26T11-55-02-${ID}.jsonl`;

/** A user message with these texts. `kinds` is what it says of them; nothing when it is undefined. */
function userMessage(texts, kinds, fields = {}) {
  const content = Array.isArray(texts) ? texts.map((text) => ({ type: 'input_text', text })) : texts;
  const said =
    kinds === undefined
      ? {}
      : {
          internal_chat_message_metadata_passthrough: {
            turn_id: 't1',
            create_time: 1767261600.5,
            content_item_kinds: kinds,
            content_item_metadata: [{ provenance: { type: 'user' } }],
          },
        };
  return { timestamp: '2026-01-01T10:00:02.000Z', ordinal: 3, type: 'response_item', payload: { type: 'message', id: 'msg_1', role: 'user', content, ...said, ...fields } };
}

/** What the index and the viewer make of these records, in a session with one answer. */
function readBoth(...records) {
  const all = [
    { timestamp: '2026-01-01T10:00:00.000Z', type: 'session_meta', payload: { id: ID, cwd: '/Users/demo/app' } },
    ...records,
    { timestamp: '2026-01-01T10:00:03.000Z', type: 'response_item', payload: { type: 'message', id: 'msg_2', role: 'assistant', content: [{ type: 'output_text', text: 'Done.' }], internal_chat_message_metadata_passthrough: { turn_id: 't1', content_item_kinds: ['unknown'] } } },
  ];
  return withFixture({ [NAME]: all.map((record) => JSON.stringify(record)).join('\n') + '\n' }, (dir) => {
    const row = codex.readSessionFile(path.join(dir, NAME), 'f');
    const viewer = codex.toViewerEntries(all).map((entry) => entry.message.content[0].text);
    return { title: row && row.summary, count: row && row.messageCount, searched: row && row.textContent, viewer };
  });
}

module.exports = { rollout, withFixture, ID, NAME, userMessage, readBoth };
