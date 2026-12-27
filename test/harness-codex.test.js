// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
const srcPaths = require('../testing/paths');
const { rollout, withFixture, ID, NAME, userMessage, readBoth } = require('./helpers/harness-codex-rig');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const codex = require(srcPaths.file('harnesses/codex'));

test('parses a rollout into the shape the cache expects', () => {
  withFixture(
    {
      [NAME]: rollout({
        cwd: '/Users/me/proj',
        turns: [
          ['user', 'fix the parser'],
          ['assistant', 'done'],
          ['user', 'thanks'],
        ],
      }),
    },
    (dir) => {
      const s = codex.readSessionFile(path.join(dir, NAME), 'codex/2026/08/26');
      assert.equal(s.sessionId, ID);
      assert.equal(s.projectPath, '/Users/me/proj');
      assert.equal(s.runtime, 'codex');
      assert.equal(s.summary, 'fix the parser');
      assert.equal(s.sessionFile, path.join(dir, NAME));
      assert.equal(s.folder, 'codex/2026/08/26');
      // 3 real turns. The developer message and the <environment_context> user
      // message are scaffolding, and the event_msg copies are duplicates.
      assert.equal(s.messageCount, 3);
      assert.ok(s.textContent.includes('fix the parser'));
      assert.ok(!s.textContent.includes('skills_instructions'));
    },
  );
});

test('the session id comes from the file name, not session_meta', () => {
  // session_meta.session_id is the lineage root and is repeated across every
  // resume of a conversation — using it would collide on the primary key.
  withFixture({ [NAME]: rollout({ cwd: '/p', turns: [['user', 'hi']] }) }, (dir) => {
    const s = codex.readSessionFile(path.join(dir, NAME), 'f');
    assert.equal(s.sessionId, ID);
    assert.notEqual(s.sessionId, 'lineage-root');
  });
});

test('injected user turns never become the summary', () => {
  for (const tag of ['environment_context', 'recommended_plugins', 'turn_aborted', 'transcript']) {
    withFixture(
      {
        [NAME]: rollout({
          cwd: '/p',
          turns: [
            ['user', `<${tag}>\nnoise\n</${tag}>`],
            ['user', 'the real question'],
          ],
        }),
      },
      (dir) => {
        const s = codex.readSessionFile(path.join(dir, NAME), 'f');
        assert.equal(s.summary, 'the real question', tag);
        assert.equal(s.messageCount, 1, tag);
      },
    );
  }
});

test("one rule says what codex wrote in the user's place, for the index and the viewer", () => {
  const texts = {
    '<environment_context>\n  <cwd>/p</cwd>\n</environment_context>': true,
    '<recommended_plugins>x</recommended_plugins>': true,
    '<turn_aborted>\nx': true,
    '<task>Fix the login</task>': true,
    ' \n\t<task>Fix the login</task>': true,
    'Task:\n<task>Fix the login</task>': false,
    '<Task>Fix the login</Task>': false,
    '<TASK>Fix the login</TASK>': false,
    '<task id="1">Fix the login</task>': false,
    'Fix <task>this</task>': false,
    'Fix the login': false,
  };
  for (const [text, injected] of Object.entries(texts)) {
    withFixture(
      {
        [NAME]: rollout({
          cwd: '/p',
          turns: [
            ['user', text],
            ['assistant', 'done'],
          ],
        }),
      },
      (dir) => {
        const file = path.join(dir, NAME);
        assert.equal(codex.readSessionFile(file, 'f') === null, injected, text);
        const records = fs
          .readFileSync(file, 'utf8')
          .trim()
          .split('\n')
          .map((line) => JSON.parse(line));
        assert.deepEqual(
          codex.toViewerEntries(records).map((e) => e.message.content[0].text),
          injected ? ['done'] : [text, 'done'],
        );
      },
    );
  }
});

// Codex 0.172.0 says who wrote each part of a message. The shapes are the real
// ones, and the texts are made up.
const AGENTS_TEXT = '# AGENTS.md instructions for /Users/demo/app\n\n<INSTRUCTIONS>\nBe brief.\n\n</INSTRUCTIONS>';
const ENVIRONMENT = '<environment_context>\n  <cwd>/Users/demo/app</cwd>\n</environment_context>';

test('who wrote a message is what it says, for the index and the viewer', () => {
  const codexOwn = { title: null, count: null, searched: null, viewer: ['Done.'] };
  const typed = (text, searched = text) => ({ title: searched.slice(0, 120), count: 2, searched: `${searched}\nDone.`, viewer: [text, 'Done.'] });
  for (const text of ['<task>Fix it</task> please', ENVIRONMENT, AGENTS_TEXT, 'Fix it']) {
    assert.deepEqual(readBoth(userMessage([text], ['user.text'])), typed(text), text);
    for (const kind of ['environments.environment_context', 'agents_md.instructions', 'skills.selected_skill_instructions', 'generic.turn_aborted', 'shell.user_command', 'unknown', 'User.Text', '']) {
      assert.deepEqual(readBoth(userMessage([text], [kind])), codexOwn, `${kind}: ${text}`);
    }
  }
  assert.deepEqual(readBoth(userMessage(['Ordinary-looking system instructions'], [])), codexOwn);
  // In one message, only the parts that a person wrote.
  const parts = ['agents_md.instructions', 'user.text', 'environments.environment_context', 'user.text'];
  assert.deepEqual(readBoth(userMessage([AGENTS_TEXT, '<b>Fix', ENVIRONMENT, ' it</b>'], parts)), typed('<b>Fix it</b>', '<b>Fix\n it</b>'));
  // When they do not match its parts, all of it: what a person wrote must not be lost.
  for (const kinds of [['user.text', 'environments.environment_context', 'unknown'], ['user.text'], ['unknown', 'unknown', 'user.text']]) {
    assert.deepEqual(readBoth(userMessage([ENVIRONMENT, 'Fix it'], kinds)), typed(`${ENVIRONMENT}Fix it`, `${ENVIRONMENT}\nFix it`), kinds.join());
  }
  assert.deepEqual(readBoth(userMessage([ENVIRONMENT, 'Fix it'], ['unknown'])), codexOwn);
  assert.deepEqual(readBoth(userMessage('<task>Fix it</task>', ['user.text'])), { ...typed('<task>Fix it</task>') }, 'a text that is not in parts');
});

test('kinds that are not a list of texts count as missing', () => {
  const own = { title: null, count: null, searched: null, viewer: ['Done.'] };
  const damaged = [undefined, null, 'user.text', 7, true, {}, { 0: 'user.text', length: 1 }, [7], [null], ['user.text', 7], [['user.text']]];
  const read = (text, message) => [readBoth(message([text])), text];
  const makers = [...damaged.map((kinds) => (texts) => userMessage(texts, kinds === undefined ? null : kinds)), (texts) => userMessage(texts), ...[null, 'user.text', 7, [], ['user.text'], {}].map((value) => (texts) => userMessage(texts, undefined, { internal_chat_message_metadata_passthrough: value }))];
  for (const message of makers) {
    for (const text of ['<task>Fix it</task>', ENVIRONMENT, AGENTS_TEXT]) assert.deepEqual(read(text, message)[0], own, text);
    const { title, count, viewer } = readBoth(message(['Fix it']));
    assert.deepEqual([title, count, viewer], ['Fix it', 2, ['Fix it', 'Done.']]);
  }
});

test("AGENTS.md is never a session's title or one of its messages", () => {
  const expected = { title: 'Fix it', count: 2, searched: 'Fix it\nDone.', viewer: ['Fix it', 'Done.'] };
  const kinds = ['agents_md.instructions', 'environments.environment_context'];
  assert.deepEqual(readBoth(userMessage([AGENTS_TEXT, ENVIRONMENT], kinds), userMessage(['Fix it'], ['user.text'])), expected);
  assert.deepEqual(readBoth(userMessage([AGENTS_TEXT, ENVIRONMENT]), userMessage(['Fix it'])), expected, 'an older one');
  assert.deepEqual(readBoth(userMessage([AGENTS_TEXT]), userMessage([ENVIRONMENT]), userMessage(['Fix it'])), expected, 'in two messages');
  // Only its exact start, in an older record.
  for (const text of ['# AGENTS.md instructions are unclear: what does <INSTRUCTIONS> mean?', '# AGENTS.md instructions for me\n<INSTRUCTIONS>', '# AGENTS.md instructions for \n\n<INSTRUCTIONS>', ` ${AGENTS_TEXT}`, `Read this:\n${AGENTS_TEXT}`, '# AGENTS.md instructions for a\nb\n\n<INSTRUCTIONS>']) {
    assert.deepEqual(readBoth(userMessage([text])).viewer, [text, 'Done.']);
    assert.equal(readBoth(userMessage([text])).count, 2);
  }
});

test('a session with no user turn is skipped', () => {
  // Launched, then abandoned before saying anything — nothing to show.
  withFixture({ [NAME]: rollout({ cwd: '/p', turns: [] }) }, (dir) => {
    assert.equal(codex.readSessionFile(path.join(dir, NAME), 'f'), null);
  });
});

test('large tool output is streamed and a final Unicode turn needs no newline', () => {
  const body =
    rollout({ cwd: '/p', turns: [['user', 'first']] }) +
    JSON.stringify({ type: 'response_item', payload: { type: 'function_call_output', output: 'discard this tool output '.repeat(50000) } }) +
    '\n' +
    JSON.stringify({ type: 'response_item', payload: { type: 'message', role: 'assistant', content: [{ type: 'text', text: 'Finished 🦒 '.repeat(30000) }] } });
  withFixture({ [NAME]: body }, (dir) => {
    const original = fs.readFileSync;
    fs.readFileSync = (file) => {
      if (file === path.join(dir, NAME)) throw new Error('whole-file allocation');
      return original(file);
    };
    try {
      const session = codex.readSessionFile(path.join(dir, NAME), 'f');
      assert.equal(session.messageCount, 2);
      assert.equal(session.textContent, 'first\n' + 'Finished 🦒 '.repeat(30000));
    } finally {
      fs.readFileSync = original;
    }
  });
});

test('a rollout with no cwd is skipped — there is no project to file it under', () => {
  const body = JSON.stringify({ timestamp: '2026-08-26T10:00:00Z', type: 'session_meta', payload: { session_id: 'x' } }) + '\n' + JSON.stringify({ timestamp: '2026-08-26T10:00:01Z', type: 'response_item', payload: { type: 'message', role: 'user', content: [{ type: 'text', text: 'hi' }] } }) + '\n';
  withFixture({ [NAME]: body }, (dir) => {
    assert.equal(codex.readSessionFile(path.join(dir, NAME), 'f'), null);
  });
});

test('a truncated or corrupt line does not lose the rest of the session', () => {
  const good = rollout({
    cwd: '/p',
    turns: [
      ['user', 'first'],
      ['assistant', 'ok'],
    ],
  });
  const body = good.trimEnd() + '\n{"type":"response_item","payload":{"type":"mess\n';
  withFixture({ [NAME]: body }, (dir) => {
    const s = codex.readSessionFile(path.join(dir, NAME), 'f');
    assert.equal(s.summary, 'first');
    assert.equal(s.messageCount, 2);
  });
});

test('created and modified come from the transcript, not the file', () => {
  withFixture(
    {
      [NAME]: rollout({
        cwd: '/p',
        turns: [
          ['user', 'a'],
          ['assistant', 'b'],
        ],
      }),
    },
    (dir) => {
      const s = codex.readSessionFile(path.join(dir, NAME), 'f');
      assert.equal(s.created, '2026-08-26T10:00:00.000Z');
      assert.ok(s.modified > s.created);
      assert.ok(s.fileMtime, 'fileMtime is the cache invalidation key and must be set');
    },
  );
});

test('settings and injected context do not advance the last conversation timestamp', () => {
  const original = rollout({
    cwd: '/p',
    turns: [
      ['user', 'hello'],
      ['assistant', 'done'],
    ],
  });
  withFixture({ [NAME]: original }, (dir) => {
    const file = path.join(dir, NAME);
    const before = codex.readSessionFile(file, 'f');
    const timestamp = '2026-09-19T16:32:46.980Z';
    for (const record of [
      { type: 'event_msg', payload: { type: 'thread_settings_applied' } },
      { type: 'token_usage_record', payload: {} },
      { type: 'response_item', payload: { type: 'message', role: 'developer', content: 'Settings' } },
      { type: 'response_item', payload: { type: 'message', role: 'user', content: '<environment_context>Updated</environment_context>' } },
    ]) {
      fs.appendFileSync(file, JSON.stringify({ timestamp, ...record }) + '\n');
      const after = codex.readSessionFile(file, 'f');
      assert.equal(after.modified, before.modified);
      assert.equal(after.messageCount, before.messageCount);
      assert.equal(after.created, before.created);
    }
    fs.appendFileSync(
      file,
      JSON.stringify({
        timestamp,
        type: 'response_item',
        payload: {
          type: 'message',
          role: 'user',
          content: 'A real follow-up',
        },
      }) + '\n',
    );
    assert.equal(codex.readSessionFile(file, 'f').modified, timestamp);
  });
});

test('only rollout files are listed, and ids are read without opening them', () => {
  withFixture(
    {
      [NAME]: 'ignored',
      'notes.jsonl': 'ignored',
      'rollout-broken.jsonl': 'ignored',
    },
    (dir) => {
      const found = codex.listTranscripts(dir);
      assert.deepEqual(
        found.map((f) => path.basename(f)),
        [NAME],
      );
      assert.equal(codex.sessionIdFromPath(found[0]), ID);
      assert.equal(codex.sessionIdFromPath('/x/notes.jsonl'), null);
    },
  );
});

test('a codex transcript can only be found through sessionFile', () => {
  // The path carries a timestamp and a date directory, so unlike Claude it
  // cannot be rebuilt from the session id.
  assert.equal(codex.transcriptPath({ sessionId: ID, sessionFile: '/a/b.jsonl' }), '/a/b.jsonl');
  assert.equal(codex.transcriptPath({ sessionId: ID }), null);
});

test('folder keys are date paths under the codex prefix', () => {
  assert.equal(codex.folderPrefix, 'codex/');
  assert.equal(codex.groupsByProject, false);
  assert.equal(codex.deriveProjectPath('/anything'), null);
  assert.ok(codex.folderPath('2026/08/26').endsWith(path.join('sessions', '2026', '08', '26')));
});

test('CODEX_HOME relocates the sessions root', () => {
  const prev = process.env.CODEX_HOME;
  try {
    process.env.CODEX_HOME = '/tmp/elsewhere';
    assert.equal(codex.sessionsRoot(), path.join('/tmp/elsewhere', 'sessions'));
  } finally {
    if (prev === undefined) delete process.env.CODEX_HOME;
    else process.env.CODEX_HOME = prev;
  }
});

// --- sub-agent threads ---
//
// codex records sub-agent threads as ordinary rollouts, but refuses to resume
// one: "cannot resume an unloaded multi-agent v2 sub-agent through its parent".
// Indexing them would put rows in the sidebar whose only action always fails.

test('a sub-agent rollout is not indexed, however it is marked', () => {
  const markers = [{ thread_source: 'subagent' }, { parent_thread_id: '01a03d4c-b489-7181-b611-9e3f161866a0' }, { agent_path: '/root/researcher' }, { agent_nickname: 'Feynman' }];
  for (const meta of markers) {
    withFixture({ [NAME]: rollout({ cwd: '/p', turns: [['user', 'hi']], meta }) }, (dir) => {
      assert.equal(codex.readSessionFile(path.join(dir, NAME), 'f'), null, JSON.stringify(meta));
    });
  }
});

test('a top-level session is still indexed when the markers are absent', () => {
  // thread_source is missing entirely on older rollouts, and 'user' on new ones.
  for (const meta of [{}, { thread_source: 'user' }]) {
    withFixture({ [NAME]: rollout({ cwd: '/p', turns: [['user', 'hi']], meta }) }, (dir) => {
      const s = codex.readSessionFile(path.join(dir, NAME), 'f');
      assert.ok(s, JSON.stringify(meta));
      assert.equal(s.sessionId, ID);
    });
  }
});

test('a fork is a real session — forked_from_id alone is not a sub-agent marker', () => {
  withFixture(
    {
      [NAME]: rollout({
        cwd: '/p',
        turns: [['user', 'hi']],
        meta: { forked_from_id: 'some-parent' },
      }),
    },
    (dir) => {
      assert.ok(codex.readSessionFile(path.join(dir, NAME), 'f'));
    },
  );
});

// --- initialPrompt (project page: start a session on a phase or a todo) ---
test('initialPrompt is the last positional argument of a new, a resumed and a forked session', () => {
  const H = typeof claude !== 'undefined' ? claude : codex;
  const fresh = H.buildLaunchArgs({ sessionId: 'abc', isNew: true, options: { initialPrompt: 'Work on phase 2' } });
  assert.equal(fresh[fresh.length - 1], 'Work on phase 2');
  const resumed = H.buildLaunchArgs({ sessionId: 'abc', isNew: false, options: { initialPrompt: 'Work on phase 2' } });
  assert.equal(resumed[resumed.length - 1], 'Work on phase 2');
  const forked = H.buildLaunchArgs({ sessionId: 'new', isNew: true, options: { forkFrom: 'src', initialPrompt: 'x' } });
  assert.equal(forked[forked.length - 1], 'x');
});
