// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The answers of side questions (/btw), which Claude Code writes nowhere: a
// SubagentStop hook saves them (src/main/side-answers.ts), and the settings
// switch adds that hook to Claude's settings and takes it away
// (src/main/claude-hook-settings.ts).
//
//   node testing/run-node-tests.mjs test/side-answers.test.js

const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

const paths = require('../testing/paths');
const { recordSideAnswer, readAnswers, ANSWERS_FILE_NAME } = require(paths.file('src/main/side-answers'));
const hooks = require(paths.file('src/main/claude-hook-settings'));

const AT = Date.UTC(2026, 0, 2, 10, 0, 0);
const ISO = new Date(AT).toISOString();

function folder(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ax-answers-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}
const jsonl = (rows) => rows.map((row) => `${JSON.stringify(row)}\n`).join('');
const readRows = (file) => (fs.existsSync(file) ? fs.readFileSync(file, 'utf8').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l)) : []);

describe('saving an answer', () => {
  const turnUser = (promptId, content = 'go') => ({ type: 'user', promptId, message: { content } });
  const said = (stop) => ({ type: 'assistant', message: { stop_reason: stop, content: [] } });

  function setup(t, { transcript = [turnUser('p1'), said('end_turn')], asked = [{ display: '/btw why?', sessionId: 's1', timestamp: AT }] } = {}) {
    const dir = folder(t);
    const files = { historyFile: path.join(dir, 'history.jsonl'), answersFile: path.join(dir, 'projects', 'btw-answers.jsonl') };
    fs.writeFileSync(files.historyFile, jsonl(asked));
    const transcriptFile = path.join(dir, 's1.jsonl');
    fs.writeFileSync(transcriptFile, jsonl(transcript));
    const input = (extra = {}) => ({
      hook_event_name: 'SubagentStop', session_id: 's1', transcript_path: transcriptFile, prompt_id: 'p-new',
      agent_type: '', agent_transcript_path: path.join(dir, 'none.jsonl'), last_assistant_message: 'Because.', ...extra,
    });
    return { dir, files, input, record: (extra, now = AT + 3000) => recordSideAnswer(input(extra), { ...files, now }) };
  }

  test('an answer asked while nothing runs is saved with its question, once, for the owner only', (t) => {
    const { files, record } = setup(t);
    assert.equal(record(), true);
    assert.deepEqual(readRows(files.answersFile), [{ sessionId: 's1', askedAt: ISO, question: 'why?', answer: 'Because.', answeredAt: new Date(AT + 3000).toISOString() }]);
    assert.equal(record(), false);
    if (process.platform !== 'win32') assert.equal(fs.statSync(files.answersFile).mode & 0o777, 0o600);
  });

  test('an answer asked while a turn runs carries the id of that turn, and is saved', (t) => {
    const { record } = setup(t, { transcript: [turnUser('p1'), said('tool_use')] });
    assert.equal(record({ prompt_id: 'p1' }), true);
  });

  test('what follows a turn that has ended, as a prompt suggestion does, is not an answer', (t) => {
    const { files, record } = setup(t, { transcript: [turnUser('p1'), said('tool_use'), turnUser('p1', [{ type: 'tool_result' }]), said('end_turn')] });
    assert.equal(record({ prompt_id: 'p1' }), false);
    assert.deepEqual(readRows(files.answersFile), []);
  });

  test('an agent with a type or a transcript of its own, an empty reply and other events are not answers', (t) => {
    const { dir, record } = setup(t);
    const own = path.join(dir, 'agent.jsonl');
    fs.writeFileSync(own, '');
    assert.equal(record({ agent_type: 'general-purpose' }), false);
    assert.equal(record({ agent_transcript_path: own }), false);
    assert.equal(record({ last_assistant_message: '  ' }), false);
    assert.equal(record({ last_assistant_message: 42 }), false);
    assert.equal(record({ last_assistant_message: undefined }), false);
    assert.equal(record({ hook_event_name: 'Stop' }), false);
  });

  test('without a side question asked in the last ten minutes in that session, nothing is saved', (t) => {
    const { record } = setup(t, { asked: [{ display: '/btw why?', sessionId: 's2', timestamp: AT }, { display: 'hello', sessionId: 's1', timestamp: AT }] });
    assert.equal(record(), false);
    assert.equal(setup(t).record({}, AT + 11 * 60_000), false);
  });

  test('the hook program reads its input, saves, and ends well whatever it is given', (t) => {
    const { dir, files, input } = setup(t, { asked: [{ display: '/btw why?', sessionId: 's1', timestamp: Date.now() }] });
    const run = (text) => execFileSync(process.execPath, ['--import', 'tsx', paths.file('src/main/btw-hook'), files.answersFile], { input: text, env: { ...process.env, CLAUDE_CONFIG_DIR: dir }, encoding: 'utf8' });
    assert.equal(run('not json'), '');
    assert.equal(run(JSON.stringify(input())), '');
    assert.equal(readRows(files.answersFile)[0].answer, 'Because.');
  });
});

describe('the file of saved answers', () => {
  test('it has a name of its own, and what it holds is read back row by row, a missing file or a damaged row giving nothing', (t) => {
    assert.equal(ANSWERS_FILE_NAME, 'btw-answers.jsonl');
    const file = path.join(folder(t), ANSWERS_FILE_NAME);
    assert.deepEqual(readAnswers(file), []);
    const row = { sessionId: 's1', askedAt: ISO, question: 'why?', answer: 'Because.', answeredAt: ISO };
    fs.writeFileSync(file, `${JSON.stringify(row)}\nnot json\nnull\n${JSON.stringify({ sessionId: 's2' })}\n`);
    assert.deepEqual(readAnswers(file), [row]);
  });

  test('the hook program saves nothing without a file to save in, and reads the history from ~/.claude without CLAUDE_CONFIG_DIR', (t) => {
    const home = folder(t);
    fs.mkdirSync(path.join(home, '.claude'));
    fs.writeFileSync(path.join(home, '.claude', 'history.jsonl'), jsonl([{ display: '/btw why?', sessionId: 's1', timestamp: Date.now() }]));
    const input = JSON.stringify({ hook_event_name: 'SubagentStop', session_id: 's1', agent_type: '', last_assistant_message: 'Because.' });
    const run = (args) => {
      const env = { ...process.env, HOME: home, USERPROFILE: home };
      delete env.CLAUDE_CONFIG_DIR;
      return execFileSync(process.execPath, ['--import', 'tsx', paths.file('src/main/btw-hook'), ...args], { input, env, encoding: 'utf8' });
    };
    const answersFile = path.join(home, ANSWERS_FILE_NAME);
    assert.equal(run([]), '');
    assert.equal(fs.existsSync(answersFile), false);
    assert.equal(run([answersFile]), '');
    assert.equal(readRows(answersFile)[0].answer, 'Because.');
  });
});

describe('the hook in Claude\'s settings', () => {
  const COMMAND = hooks.sideAnswersCommand({ execPath: '/Apps/Ax "1"/ax', script: '/Apps/ax/btw-hook.js', answersFile: '/home/user/Axiboard/btw-answers.jsonl' });
  const theirs = { matcher: '', hooks: [{ type: 'command', command: 'notify.sh' }] };
  const read = (file) => JSON.parse(fs.readFileSync(file, 'utf8'));

  test('the command runs only while the program is there, quoted for the shell', () => {
    assert.equal(COMMAND, 'if [ -x "/Apps/Ax \\"1\\"/ax" ]; then ELECTRON_RUN_AS_NODE=1 "/Apps/Ax \\"1\\"/ax" "/Apps/ax/btw-hook.js" "/home/user/Axiboard/btw-answers.jsonl"; fi');
  });

  test('on adds one hook and keeps everything else; off takes only that one away', (t) => {
    const file = path.join(folder(t), 'settings.json');
    const before = { model: 'opus', hooks: { SubagentStop: [theirs], Stop: [theirs] } };
    fs.writeFileSync(file, JSON.stringify(before));
    assert.deepEqual(hooks.sideAnswersHook(file), { on: false });
    assert.deepEqual(hooks.setSideAnswersHook(file, COMMAND), { on: true, command: COMMAND });
    hooks.setSideAnswersHook(file, COMMAND);
    assert.deepEqual(read(file), { ...before, hooks: { Stop: [theirs], SubagentStop: [theirs, { hooks: [{ type: 'command', command: COMMAND, timeout: 10 }] }] } });
    assert.deepEqual(hooks.setSideAnswersHook(file, null), { on: false });
    assert.deepEqual(read(file), before);
  });

  test('a missing file is made, and left without hooks when turned off', (t) => {
    const file = path.join(folder(t), '.claude', 'settings.json');
    assert.deepEqual(hooks.sideAnswersHook(file), { on: false });
    hooks.setSideAnswersHook(file, COMMAND);
    assert.equal(hooks.sideAnswersHook(file).on, true);
    hooks.setSideAnswersHook(file, null);
    assert.deepEqual(read(file), {});
  });

  test('a file that cannot be understood is not touched', (t) => {
    const file = path.join(folder(t), 'settings.json');
    for (const text of ['{ broken', '[]', '{"hooks":[]}', '{"hooks":{"SubagentStop":{}}}']) {
      fs.writeFileSync(file, text);
      assert.match(hooks.setSideAnswersHook(file, COMMAND).error, /not changed/);
      assert.equal(fs.readFileSync(file, 'utf8'), text);
    }
  });

  test('a settings file that is a link stays a link, with its permissions', { skip: process.platform === 'win32' }, (t) => {
    const dir = folder(t);
    const real = path.join(dir, 'real.json');
    const link = path.join(dir, 'settings.json');
    fs.writeFileSync(real, '{}', { mode: 0o640 });
    fs.chmodSync(real, 0o640);
    fs.symlinkSync(real, link);
    hooks.setSideAnswersHook(link, COMMAND);
    assert.ok(fs.lstatSync(link).isSymbolicLink());
    assert.equal(fs.statSync(real).mode & 0o777, 0o640);
    assert.equal(hooks.sideAnswersHook(real).on, true);
  });
});
