// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Codex harness: matching a launch to its rollout, the state the title says, and the viewer.
const srcPaths = require('../testing/paths');
const { rollout, withFixture, ID, NAME, userMessage, readBoth } = require('./helpers/harness-codex-rig');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');

const codex = require(srcPaths.file('harnesses/codex'));

// --- new-session detection ---
//
// codex refuses a pre-assigned session id and writes nothing until the first
// turn, so a new session is launched under a temporary uuid and matched to its
// transcript afterwards.

const TAG = codex.originatorTag('3f0c8a1e-1111-4222-8333-444455556666');

test('the originator tag is safe to put in an HTTP header', () => {
  // codex forwards this value as a header and drops it if it is malformed.
  assert.match(TAG, /^axiboard_[a-z0-9]+$/);
  assert.equal(codex.launchEnv('a-b-c').CODEX_INTERNAL_ORIGINATOR_OVERRIDE, 'axiboard_abc');
});

function signals(over = {}) {
  return {
    sessionId: ID,
    originator: TAG,
    cwd: '/Users/me/proj',
    startedAt: '2026-08-26T10:00:00.000Z',
    isSubagent: false,
    ...over,
  };
}
const AT = Date.parse('2026-08-26T10:00:00.000Z');

test('an exact originator match needs no other evidence', () => {
  // Different directory, launched later — the tag alone settles it.
  assert.equal(codex.matchesLaunch(signals(), { tag: TAG, projectPath: '/elsewhere', spawnedAt: AT + 60000 }), true);
});

test('a transcript tagged for a different launch is never stolen', () => {
  // Two new codex sessions starting in one directory at the same moment is the
  // only case the cwd fallback could get wrong, so it refuses outright.
  assert.equal(codex.matchesLaunch(signals({ originator: 'axiboard_someoneelse' }), { tag: TAG, projectPath: '/Users/me/proj', spawnedAt: AT }), false);
});

test('without the tag, a same-directory transcript started after the spawn matches', () => {
  // The fallback for if CODEX_INTERNAL_ORIGINATOR_OVERRIDE ever stops working.
  assert.equal(codex.matchesLaunch(signals({ originator: 'codex_cli_rs' }), { tag: TAG, projectPath: '/Users/me/proj', spawnedAt: AT }), true);
});

test('the fallback rejects another directory, or a transcript predating the launch', () => {
  const base = { tag: TAG, projectPath: '/Users/me/proj', spawnedAt: AT };
  assert.equal(codex.matchesLaunch(signals({ originator: 'x', cwd: '/other' }), base), false);
  assert.equal(codex.matchesLaunch(signals({ originator: 'x', startedAt: '2026-08-26T09:00:00.000Z' }), base), false);
});

test('a small clock skew does not lose the match', () => {
  assert.equal(codex.matchesLaunch(signals({ originator: 'x', startedAt: '2026-08-26T09:59:58.000Z' }), { tag: TAG, projectPath: '/Users/me/proj', spawnedAt: AT }), true);
});

test('a sub-agent transcript is never adopted as a launch', () => {
  assert.equal(codex.matchesLaunch(signals({ isSubagent: true }), { tag: TAG, projectPath: '/p', spawnedAt: AT }), false);
});

test('unusable signals never match', () => {
  const c = { tag: TAG, projectPath: '/Users/me/proj', spawnedAt: AT };
  assert.equal(codex.matchesLaunch(null, c), false);
  assert.equal(codex.matchesLaunch(signals({ sessionId: null }), c), false);
  assert.equal(codex.matchesLaunch(signals({ originator: 'x', startedAt: null }), c), false);
});

test('readLaunchSignals reads a real rollout head', () => {
  withFixture(
    {
      [NAME]: rollout({
        cwd: '/Users/me/proj',
        turns: [['user', 'hi']],
        meta: { originator: TAG, timestamp: '2026-08-26T10:00:00.000Z' },
      }),
    },
    (dir) => {
      const s = codex.readLaunchSignals(path.join(dir, NAME));
      assert.equal(s.sessionId, ID);
      assert.equal(s.originator, TAG);
      assert.equal(s.cwd, '/Users/me/proj');
      assert.equal(s.isSubagent, false);
    },
  );
});

test('a half-written first line yields nothing rather than a wrong match', () => {
  // The watcher fires the moment the file is created; codex may still be
  // writing session_meta. Returning null means "try again on the next event".
  withFixture({ [NAME]: '{"type":"session_meta","payload":{"cwd":"/Users' }, (dir) => {
    assert.equal(codex.readLaunchSignals(path.join(dir, NAME)), null);
  });
  withFixture({ [NAME]: '' }, (dir) => {
    assert.equal(codex.readLaunchSignals(path.join(dir, NAME)), null);
  });
  assert.equal(codex.readLaunchSignals('/definitely/not/here.jsonl'), null);
});

test('a file whose first line is not session_meta is not a launch', () => {
  withFixture({ [NAME]: '{"type":"event_msg","payload":{"type":"task_started"}}\n' }, (dir) => {
    assert.equal(codex.readLaunchSignals(path.join(dir, NAME)), null);
  });
});

// --- activity signalling ---
//
// Axiboard shows a session as working, idle-with-a-response, or blocked on
// the user. codex reports the first through its terminal title and the other
// two through OSC 9, with different wording from Claude.

test('a braille spinner in the title means the session is working', () => {
  for (const frame of ['⠋', '⠙', '⠹', '⠸', '⠼', '⠴', '⠦', '⠧', '⠇', '⠏']) {
    assert.equal(codex.parseTitleState(frame + ' myproject'), 'busy', frame);
  }
});

test('"Action Required" in the title means the session is blocked on the user', () => {
  // The signal the user sees. It must not depend on OSC 9, which only fires
  // when the CLI's notifications are on — a session started before Axiboard
  // began forcing them has none.
  assert.equal(codex.parseTitleState('[ . ] Action Required | my-app'), 'attention');
  assert.equal(codex.parseTitleState('[ ! ] Action Required | Open link'), 'attention');
  assert.equal(codex.parseTitleState('[ ! ] action required'), 'attention');
});

test('the title is scanned whole, since its item order is configurable', () => {
  // [tui].terminal_title is a user-configured list of items, so the spinner is
  // not necessarily first. Reading only charAt(0) would call a working session
  // idle for anyone who reordered it.
  assert.equal(codex.parseTitleState('myproject ⠹'), 'busy');
  assert.equal(codex.parseTitleState('main | myproject | [ . ] Action Required'), 'attention');
});

test('blocked beats working when a title somehow carries both', () => {
  assert.equal(codex.parseTitleState('⠹ [ . ] Action Required'), 'attention');
});

test('a title without a spinner means idle — codex has no idle glyph', () => {
  // Claude marks idle with ✳; codex just drops the prefix, so the absence of a
  // spinner is the only signal. Reading it as "no information" would leave the
  // session spinning in the sidebar forever.
  assert.equal(codex.parseTitleState('myproject'), 'idle');
  assert.equal(codex.parseTitleState('~/dev/api-service'), 'idle');
});

test('an empty title says nothing either way', () => {
  assert.equal(codex.parseTitleState(''), null);
  assert.equal(codex.parseTitleState(null), null);
  assert.equal(codex.parseTitleState(undefined), null);
});

test('an approval request is what blocks a session on the user', () => {
  assert.equal(codex.classifyNotification('Approval requested: /bin/zsh -lc "rm -rf x"'), 'attention');
  assert.equal(codex.classifyNotification('approval requested: something'), 'attention');
});

test('any other notification is a finished turn', () => {
  // codex sends the agent's final message when a turn completes, so the text is
  // arbitrary — anything that is not an approval request means "come read this".
  assert.equal(codex.classifyNotification('beta'), 'idle');
  assert.equal(codex.classifyNotification('I fixed the parser and ran the tests.'), 'idle');
  assert.equal(codex.classifyNotification(''), null);
  assert.equal(codex.classifyNotification(null), null);
});

test('launching always turns codex notifications on', () => {
  // No OSC 9 without them, and 'unfocused' would suppress exactly the case that
  // matters — the user looking at a different session.
  for (const opts of [{}, { forkFrom: 'x' }, { codexSandbox: 'read-only' }]) {
    const args = codex.buildLaunchArgs({ sessionId: ID, isNew: false, options: opts });
    const joined = args.join(' ');
    assert.ok(joined.includes('tui.notifications=true'), joined);
    assert.ok(joined.includes('tui.notification_method="osc9"'), joined);
    assert.ok(joined.includes('tui.notification_condition="always"'), joined);
    // Without pinning the item list, a user whose title omits `activity` would
    // give Axiboard no way to see the session working or blocked.
    assert.ok(joined.includes('tui.terminal_title=["activity","project-name"]'), joined);
  }
});

test('the subcommand stays first, ahead of the config overrides', () => {
  // `codex -c ... resume <id>` is not valid; the subcommand has to lead.
  assert.equal(codex.buildLaunchArgs({ sessionId: ID, isNew: false, options: {} })[0], 'resume');
  assert.equal(codex.buildLaunchArgs({ sessionId: ID, isNew: false, options: {} })[1], ID);
  assert.equal(codex.buildLaunchArgs({ sessionId: 'n', isNew: true, options: { forkFrom: ID } })[0], 'fork');
  assert.equal(codex.buildLaunchArgs({ sessionId: ID, isNew: true, options: {} })[0], '-c');
});

// --- viewer normalisation ---
//
// The JSONL viewer speaks Claude's transcript format, so a rollout is mapped
// onto it rather than the viewer learning a second one.

function responseItem(payload, timestamp = '2026-08-26T10:00:00Z') {
  return { timestamp, type: 'response_item', payload };
}

test('user and assistant text become viewer messages', () => {
  const out = codex.toViewerEntries([responseItem({ type: 'message', role: 'user', content: [{ type: 'input_text', text: 'hello' }] }), responseItem({ type: 'message', role: 'assistant', content: [{ type: 'output_text', text: 'hi back' }] })]);
  assert.equal(out.length, 2);
  assert.equal(out[0].type, 'user');
  assert.equal(out[0].message.content[0].type, 'text');
  assert.equal(out[0].message.content[0].text, 'hello');
  assert.equal(out[1].message.role, 'assistant');
  assert.equal(out[1].message.content[0].text, 'hi back');
});

test('CLI scaffolding is left out of the viewer too', () => {
  const out = codex.toViewerEntries([
    responseItem({ type: 'message', role: 'developer', content: [{ type: 'input_text', text: '<skills_instructions>…' }] }),
    responseItem({ type: 'message', role: 'user', content: [{ type: 'input_text', text: '<environment_context>\n x\n</environment_context>' }] }),
    responseItem({ type: 'message', role: 'user', content: [{ type: 'input_text', text: 'the real question' }] }),
  ]);
  assert.equal(out.length, 1);
  assert.equal(out[0].message.content[0].text, 'the real question');
});

test('a tool call and its output are paired by call id', () => {
  // The viewer nests a result inside its call by matching tool_use.id against
  // tool_result.tool_use_id, so both have to carry codex's call_id.
  const out = codex.toViewerEntries([
    responseItem({ type: 'custom_tool_call', id: 'ctc_1', call_id: 'call_abc', name: 'exec', input: 'ls -la' }),
    responseItem({
      type: 'custom_tool_call_output',
      id: 'ctco_1',
      call_id: 'call_abc',
      output: [
        { type: 'input_text', text: 'total 0\n' },
        { type: 'input_text', text: 'a.txt\n' },
      ],
    }),
  ]);
  const call = out[0].message.content[0];
  const result = out[1].message.content[0];
  assert.equal(call.type, 'tool_use');
  assert.equal(call.id, 'call_abc');
  assert.equal(call.name, 'exec');
  assert.equal(call.input, 'ls -la');
  assert.equal(result.type, 'tool_result');
  assert.equal(result.tool_use_id, 'call_abc', 'must match the call, or the result renders detached');
  assert.equal(result.content, 'total 0\na.txt\n', 'output parts are joined');
});

test('the older function_call shape maps the same way', () => {
  const out = codex.toViewerEntries([responseItem({ type: 'function_call', call_id: 'c1', name: 'shell', arguments: '{"cmd":"ls"}' }), responseItem({ type: 'function_call_output', call_id: 'c1', output: 'ok' })]);
  assert.equal(out[0].message.content[0].name, 'shell');
  assert.equal(out[0].message.content[0].input, '{"cmd":"ls"}');
  assert.equal(out[1].message.content[0].content, 'ok');
});

test('reasoning renders only when a readable summary exists', () => {
  // The real chain of thought sits in encrypted_content, which only the API can
  // read, and summary is empty in most rollouts.
  const empty = codex.toViewerEntries([responseItem({ type: 'reasoning', summary: [], encrypted_content: 'gAAAA…' })]);
  assert.equal(empty.length, 0);

  const withSummary = codex.toViewerEntries([responseItem({ type: 'reasoning', summary: [{ type: 'summary_text', text: 'Checking the parser' }] })]);
  assert.equal(withSummary[0].message.content[0].type, 'thinking');
  assert.equal(withSummary[0].message.content[0].thinking, 'Checking the parser');
});

test('non-conversation records are skipped, and junk does not throw', () => {
  const out = codex.toViewerEntries([{ timestamp: 't', type: 'session_meta', payload: { cwd: '/p' } }, { timestamp: 't', type: 'event_msg', payload: { type: 'token_count' } }, { type: 'response_item' }, null, responseItem({ type: 'message', role: 'user', content: [{ type: 'input_text', text: 'kept' }] })]);
  assert.equal(out.length, 1);
  assert.equal(out[0].message.content[0].text, 'kept');
  assert.deepEqual(codex.toViewerEntries(null), []);
  assert.deepEqual(codex.toViewerEntries([]), []);
});

test('the error that ended a turn is an answer in the viewer, and not a message in the index', () => {
  const end = (payload) => ({ timestamp: '2026-01-01T10:00:04.000Z', ordinal: 9, type: 'event_msg', payload: { type: 'task_complete', turn_id: 't1', last_agent_message: null, ...payload } });
  const error = { message: '{"error": {"message": "Too long"}}', codex_error_info: 'other' };
  assert.deepEqual(codex.toViewerEntries([end({ error })]), [
    {
      type: 'assistant',
      timestamp: '2026-01-01T10:00:04.000Z',
      isApiErrorMessage: true,
      message: { role: 'assistant', content: [{ type: 'text', text: error.message }] },
    },
  ]);
  const typed = userMessage(['Fix it'], ['user.text']);
  assert.deepEqual(readBoth(typed, end({ error })), { title: 'Fix it', count: 2, searched: 'Fix it\nDone.', viewer: ['Fix it', error.message, 'Done.'] });
  for (const none of [undefined, null, 'text', {}, { message: '' }, { message: ' ' }, { message: 7 }]) assert.deepEqual(codex.toViewerEntries([end({ error: none })]), []);
  assert.deepEqual(codex.toViewerEntries([end({ type: 'task_started', error }), { ...end({ error }), type: 'other' }, { type: 'event_msg', payload: null }, { type: 'event_msg', payload: 'task_complete' }]), []);
});

test("each message has its record's id, and what else is new is not shown", () => {
  const message = (id, role, text) => responseItem({ type: 'message', id, role, content: [{ type: 'text', text }] });
  const out = codex.toViewerEntries([message('msg_u', 'user', 'Hi'), message('msg_a', 'assistant', 'Hello')]);
  assert.deepEqual(
    out.map((entry) => entry.message.id),
    ['msg_u', 'msg_a'],
  );
  for (const none of [undefined, null, '', 7, {}, ['msg']]) {
    assert.deepEqual(codex.toViewerEntries([message(none, 'assistant', 'Hello')]), [{ type: 'assistant', timestamp: '2026-08-26T10:00:00Z', message: { role: 'assistant', content: [{ type: 'text', text: 'Hello' }] } }], 'as it was');
  }
  // A summary is still in the viewer, the same as any other answer except for its mark.
  const summary = message('msg_s', 'assistant', 'All done.');
  const [plain] = codex.toViewerEntries([summary]);
  assert.deepEqual(codex.toViewerEntries([summary, { type: 'compacted', payload: { message: 'Summary:\nAll done.' } }]), [{ ...plain, isCompactSummary: true }]);
  // Nothing else has an id: the phone and the viewer use the ids of tool calls and of whole entries.
  for (const entry of out) assert.equal('uuid' in entry || 'id' in entry, false);
});

test('timestamps are carried through for the viewer to show', () => {
  const out = codex.toViewerEntries([responseItem({ type: 'message', role: 'user', content: [{ type: 'input_text', text: 'x' }] }, '2026-08-26T12:34:56Z')]);
  assert.equal(out[0].timestamp, '2026-08-26T12:34:56Z');
});
