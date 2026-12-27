// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A transcript written by a later version of a CLI: with fields, blocks and
// records nobody knows yet, every reader of it says what it said before.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const paths = require('../testing/paths');
const { START, addFields, addBlocks, addRecords, transcripts } = require('../testing/future-transcripts');

const { claudeReader } = require(paths.file('src/main/activity/extract-claude'));
const { codexReader } = require(paths.file('src/main/activity/extract-codex'));
const { readOpencodeMessages } = require(paths.file('src/main/activity/extract-opencode'));
const { lastMessages } = require(paths.file('session-control'));
const { readContextUsage } = require(paths.file('context-usage-read'));
const { createTurnText } = require(paths.file('turn-text'));
const { getHarness } = require(paths.file('harnesses'));
const { Transcript } = require(paths.file('shared/src/chat/transcript'));

const CHANGES = {
  'unknown fields': ({ records }) => records.map(addFields),
  'unknown blocks': ({ records }) => records.map(addBlocks),
  'unknown records': ({ records, unknown }) => addRecords(records, unknown),
  'all of them': ({ records, unknown }) => addRecords(records, unknown).map((record) => addFields(addBlocks(record))),
};

/** The events of a line reader, and what it keeps for the next read. */
function readLines(create, records) {
  const events = [];
  const reader = create((event) => events.push(event), { agent: null });
  for (const record of records) reader.line(JSON.stringify(record));
  return { events, state: reader.state() };
}

function readRows(records) {
  const events = [];
  readOpencodeMessages(records, (event) => events.push(event), { agent: null });
  return events;
}

const EXTRACTORS = {
  claude: (records) => readLines(claudeReader, records),
  codex: (records) => readLines(codexReader, records),
  opencode: readRows,
};

async function contextOf(cli, records, t) {
  if (cli === 'opencode') {
    // As the database is asked: the answers and compactions, the newest first.
    const newest = records.filter(({ type }) => type === 'assistant' || type === 'compaction').toReversed();
    return readContextUsage({ transcriptPath: () => null, readContextMessages: () => newest }, { runtime: cli });
  }
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'future-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const file = path.join(dir, 's.jsonl');
  fs.writeFileSync(file, records.map((record) => `${JSON.stringify(record)}\n`).join(''));
  return readContextUsage({ transcriptPath: () => file }, { runtime: cli });
}

function turnTextOf(cli, entries) {
  const lastSaid = createTurnText({
    row: () => ({ sessionId: 's', runtime: cli }),
    transcripts: { recent: async () => ({ entries, complete: true }) },
    pause: async () => {},
  });
  return lastSaid('s', START);
}

/** The chat's items. A block's place in its entry names it, so another block before it changes only the name. */
function chatOf(entries) {
  const items = new Transcript({ thinking: true }).add(entries);
  return items.map((item) => ({ ...item, id: item.id.replace(/:\d+$/, '') }));
}

async function readAll(cli, records, t) {
  const entries = getHarness(cli).toViewerEntries(records);
  return {
    activity: EXTRACTORS[cli](records),
    messages: lastMessages(entries, 20, cli),
    context: await contextOf(cli, records, t),
    turnText: await turnTextOf(cli, entries),
    chat: chatOf(entries),
  };
}

// What each conversation holds, so that two readers that read nothing do not pass for equal.
const HOLDS = {
  claude: { actions: 3, messages: 4, tokens: 440, chat: 7 },
  codex: { actions: 5, messages: 3, tokens: 540, chat: 8 },
  opencode: { actions: 2, messages: 3, tokens: 540, chat: 7 },
};

for (const [cli, transcript] of Object.entries(transcripts)) {
  test(`${cli}: the readers read the conversation the changes are made to`, async (t) => {
    const read = await readAll(cli, transcript.records, t);
    const events = read.activity.events ?? read.activity;
    assert.deepEqual(
      {
        actions: events.filter(({ kind }) => kind === 'call').length,
        messages: read.messages.length,
        tokens: read.context.tokens,
        chat: read.chat.length,
      },
      HOLDS[cli],
    );
    assert.equal(read.turnText, 'All tests pass');
  });

  for (const [change, make] of Object.entries(CHANGES)) {
    test(`${cli}, ${change}: the same as before`, async (t) => {
      const before = await readAll(cli, transcript.records, t);
      const after = await readAll(cli, make(transcript), t);
      for (const reader of Object.keys(before)) assert.deepEqual(after[reader], before[reader], reader);
    });
  }
}
