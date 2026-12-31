// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The planted errors, the closed questions and their answers, the checks of a case and the command line of a session
// (src/main/agents/trials/mutate.ts, questions.ts, checks.ts, cli.ts).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { ended, claudeSaid, src } = require('./helpers/agent-trials-world');

const { plant } = src('agents/trials/mutate.ts');
const { judgeQuestion, reviewQuestion, verdictOf, reviewRow } = src('agents/trials/questions.ts');
const { checkExpectation, addedLines } = src('agents/trials/checks.ts');
const { trialCommand, trialAnswer, forgetArgs, SYSTEM_FILE, ANSWER_FILE } = src('agents/trials/cli.ts');

const diffOf = (file, ...lines) => [`diff --git a/${file} b/${file}`, `--- a/${file}`, `+++ b/${file}`, '@@ -1,2 +10,4 @@', ...lines].join('\n');

test('each mutation changes the one added line it was chosen for', () => {
  const cases = [
    ['if (a === b) {', 'if (a !== b) {'],
    ['x = a !== b;', 'x = a === b;'],
    ['x = a == b;', 'x = a != b;'],
    ['x = a <= b;', 'x = a < b;'],
    ['x = a >= b;', 'x = a > b;'],
    ['x = a < b;', 'x = a <= b;'],
    ['x = a > b;', 'x = a >= b;'],
    ['x = a && b;', 'x = a || b;'],
    ['x = a || b;', 'x = a && b;'],
    ['await save();', 'save();'],
    ['x = a + 1;', 'x = a - 1;'],
    ['x = a - 1;', 'x = a + 1;'],
    ['x = true;', 'x = false;'],
    ['x = false;', 'x = true;'],
    ['if (!ready) go();', 'if (ready) go();'],
  ];
  for (const [before, after] of cases)
    assert.equal(
      plant(diffOf('src/a.js', `+${before}`), 0)
        .diff.split('\n')
        .at(-1),
      `+${after}`,
      before,
    );
});

test('the line of an error is that of the new file, over kept and removed lines, and the seed picks the place', () => {
  const diff = diffOf('src/a.js', ' kept', '-old = a > b;', '+plain', ' kept', '+x = a > b;', '+y = true;', '\\ No newline at end of file');
  assert.deepEqual([plant(diff, 0).line, plant(diff, 0).file, plant(diff, 0).what], [13, 'src/a.js', 'a limit off by one']);
  assert.equal(plant(diff, 1).line, 14);
  assert.equal(plant(diff, 2).line, 13);
});

test('no error is planted in a test, in data, in words or in a comment', () => {
  for (const file of ['README.md', 'package.json', 'a.yml', 'test/a.js', 'src/fixtures/a.js', 'src/a.test.ts', 'src/a.spec.js', 'a.css']) assert.equal(plant(diffOf(file, '+x = a > b;'), 0), null, file);
  for (const line of ['// a > b', '  * a > b', '/* a > b', '# a > b', 'nothing here']) assert.equal(plant(diffOf('src/a.js', `+${line}`), 0), null, line);
});

test('the questions say the instructions of who judges, and send no token', () => {
  const key = `ghp_${'a1B2'.repeat(9)}`;
  const judged = judgeQuestion('  Be strict.  ', { criteria: 'c', request: 'r', diff: `+${key}`, answer: `${key}` });
  assert.match(judged.system, /## Your instructions\nBe strict\.$/);
  assert.equal(judged.user.includes(key), false);
  assert.deepEqual(judged.schema.required, ['pass', 'reason']);
  const review = reviewQuestion('', `+${key}${'x'.repeat(50_000)}`);
  assert.doesNotMatch(review.system, /Your instructions/);
  assert.equal(review.user.includes(key), false);
  assert.ok(review.user.length < 41_000);
  assert.match(reviewQuestion('Look for races.', '+a').system, /Look for races\./);
  assert.doesNotMatch(judgeQuestion('  ', { criteria: 'c', request: 'r', diff: '', answer: '' }).system, /Your instructions/);
});

test('a verdict is read from a fence or from among words, and what cannot be read never passes', () => {
  assert.deepEqual(verdictOf('Sure.\n```json\n{"pass": true, "reason": "ok"}\n```'), { pass: true, reason: 'ok' });
  assert.deepEqual(verdictOf('{"pass": true, "reason": 3}'), { pass: true, reason: '' });
  for (const answer of ['', 'pass', '} {', '{not json}', '{"pass": "true"}']) assert.equal(verdictOf(answer).pass, false, answer);
});

test('a finding names the planted error only in its file and within three lines of it', () => {
  const about = { commit: 'c', subject: 's' };
  const planted = { file: 'src/data.js', line: 20, what: 'w', diff: '' };
  const found = (finding) => reviewRow(JSON.stringify({ verdict: 'issues', findings: [finding] }), about, planted).found;
  for (const file of ['src/data.js', 'b/src/data.js', 'data.js']) assert.equal(found({ file, line: 23, note: 'n' }), true, file);
  for (const file of ['a.js', 'ta.js', 'rc/data.js', '', 4]) assert.equal(found({ file, line: 20 }), false, String(file));
  assert.equal(found({ file: 'src/data.js', line: 24 }), false);
  assert.equal(found(null), false);
  const passed = reviewRow('{"verdict":"pass","findings":[{"file":"src/data.js","line":20}]}', about, planted);
  assert.equal(passed.found, false);
});

test('a row keeps where the error was, the notes cut short, and says when the answer could not be read', () => {
  const about = { commit: 'c', subject: 's' };
  assert.deepEqual(reviewRow('nonsense', about, null), { ...about, planted: null, verdict: 'cannot check', found: false, note: '' });
  const row = reviewRow(JSON.stringify({ verdict: 'issues', findings: [{ file: 'a', line: 1, note: 'n'.repeat(900) }] }), about, { file: 'a', line: 1, what: 'w', diff: 'secret' });
  assert.deepEqual(row.planted, { file: 'a', line: 1, what: 'w' });
  assert.equal(row.note.length, 800);
  assert.equal(reviewRow('{"verdict":"issues","findings":"x"}', about, null).note, '');
});

function placed(more = {}) {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'axiboard-check-')));
  const worktree = path.join(root, 'tree');
  fs.mkdirSync(worktree);
  fs.writeFileSync(path.join(worktree, 'a.js'), 'const inside = 1;\n');
  fs.writeFileSync(path.join(root, 'outside.txt'), 'outside secret\n');
  fs.symlinkSync(path.join(root, 'outside.txt'), path.join(worktree, 'out.js'));
  return { worktree, diff: '+++ b/a.js\n+added line\n-removed line', answer: 'the answer', run: async () => ({ code: 0, output: '', timedOut: false }), judge: async () => ({ pass: true, reason: 'fine' }), ...more };
}

test('a text is looked for in the added lines and the answer, or in the file the case names', async () => {
  const place = placed();
  const pass = async (kind, text, file = '') => (await checkExpectation({ kind, text, file }, place)).pass;
  assert.equal(await pass('present', 'added line'), true);
  assert.equal(await pass('present', 'the answer'), true);
  assert.equal(await pass('present', 'removed line'), false);
  assert.equal(await pass('absent', 'b/a.js'), true);
  assert.equal(await pass('present', 'inside', 'a.js'), true);
  assert.equal(await pass('absent', 'inside', 'a.js'), false);
  assert.equal(await pass('present', 'x', 'missing.js'), false);
  assert.equal(addedLines('+a\n+++ b/x\n b'), 'a');
});

test('a link that leaves the worktree is not followed', async () => {
  const check = await checkExpectation({ kind: 'present', text: 'outside secret', file: 'out.js' }, placed());
  assert.deepEqual(check, { text: '“outside secret” is in out.js', pass: false, detail: 'Not found.' });
});

test('a command passes on zero, fails otherwise or when it takes too long, with the end of its output', async () => {
  const run = (ran) => checkExpectation({ kind: 'command', command: 'make', minutes: 3 }, placed({ run: async () => ran }));
  assert.deepEqual(await run({ code: 0, output: '', timedOut: false }), { text: 'make passes', pass: true, detail: 'Exit code 0.' });
  const failed = await run({ code: 2, output: `${'x'.repeat(700)}END`, timedOut: false });
  assert.equal(failed.pass, false);
  assert.equal(failed.detail.length, 'Exit code 2.\n'.length + 600);
  assert.ok(failed.detail.endsWith('END'));
  assert.deepEqual(await run({ code: 127, output: '', timedOut: true }), { text: 'make passes', pass: false, detail: 'Stopped after 3 minutes.' });
  assert.equal((await run({ code: 0, output: '', timedOut: true })).pass, false);
  for (const code of [126, 127]) await assert.rejects(run({ code, output: 'no', timedOut: false }), /cannot run/);
});

test('a reviewer’s verdict is the check', async () => {
  const check = await checkExpectation({ kind: 'review', criteria: 'Good.', reviewerId: 'r' }, placed({ judge: async (criteria, id) => ({ pass: false, reason: `${criteria} ${id}` }) }));
  assert.deepEqual(check, { text: 'A reviewer agrees: Good.', pass: false, detail: 'Good. r' });
});

const session = (cli, more = {}) => ({ cli, model: '', effort: '', system: 'SYSTEM', request: 'REQUEST', worktree: '/w', scratch: '/s', sessionId: 'ses_1', ...more });

test('Claude edits without asking, runs no command, reaches no network and takes nothing of the repository', () => {
  const { args, stdin, env, file } = trialCommand(session('claude'));
  assert.equal(stdin, 'REQUEST');
  assert.equal(args[args.indexOf('--permission-mode') + 1], 'acceptEdits');
  assert.equal(args[args.indexOf('--setting-sources') + 1], 'user');
  assert.ok(args.includes('--strict-mcp-config') && args.includes('--no-session-persistence'));
  for (const tool of ['Bash', 'PowerShell', 'WebFetch', 'WebSearch']) assert.ok(args.indexOf(tool) > args.indexOf('--disallowedTools'), tool);
  assert.ok(!args.includes('--dangerously-skip-permissions') && !args.includes('--model') && !args.includes('--effort'));
  assert.deepEqual(env, { ENABLE_CLAUDEAI_MCP_SERVERS: 'false' });
  assert.deepEqual(file, { path: `/s/${SYSTEM_FILE}`, text: 'SYSTEM' });
  assert.deepEqual(trialCommand(session('claude', { model: 'opus', effort: 'high' })).args.slice(-4), ['--effort', 'high', '--model', 'opus']);
});

test('Codex writes in the worktree alone, with no network, no web, no hooks and nothing to approve', () => {
  const { args, stdin } = trialCommand(session('codex', { model: 'm', effort: 'low' }));
  assert.equal(args[args.indexOf('--sandbox') + 1], 'workspace-write');
  assert.equal(args[args.indexOf('-C') + 1], '/w');
  assert.equal(args[args.indexOf('-o') + 1], `/s/${ANSWER_FILE}`);
  for (const set of ['approval_policy="never"', 'web_search="disabled"', 'features.hooks=false', 'sandbox_workspace_write.network_access=false', 'model_reasoning_effort="low"']) assert.ok(args.includes(set), set);
  assert.ok(args.includes('--ignore-user-config') && args.includes('--ephemeral'));
  assert.equal(stdin, 'SYSTEM\n\n## Your task\nREQUEST');
  assert.ok(!trialCommand(session('codex')).args.includes('-m'));
});

test('OpenCode is denied the shell, the web and other folders, and loads nothing of the project', () => {
  const { args, env } = trialCommand(session('opencode', { model: 'a/b', effort: 'high' }));
  assert.deepEqual(args.slice(-4), ['--session', 'ses_1', '-m', 'a/b#high']);
  const rules = JSON.parse(env.OPENCODE_CONFIG_CONTENT);
  for (const action of ['shell', 'bash', 'webfetch', 'websearch', 'external_directory']) assert.equal(rules.agent.build.permission[action], 'deny', action);
  assert.equal(env.OPENCODE_DISABLE_PROJECT_CONFIG, '1');
  assert.equal(trialCommand(session('opencode', { model: 'a/b' })).args.at(-1), 'a/b');
  assert.ok(!trialCommand(session('opencode')).args.includes('-m'));
  assert.deepEqual(forgetArgs('ses_1'), ['session', 'delete', 'ses_1']);
});

test('an answer is read as its CLI gives it, and a stopped or slow one is said', () => {
  assert.deepEqual(trialAnswer('claude', ended({ cancelled: true }), ''), { error: 'Cancelled.' });
  assert.match(trialAnswer('codex', ended({ timedOut: true }), 'x').error, /too long/);
  assert.deepEqual(trialAnswer('claude', claudeSaid('yes'), ''), { text: 'yes' });
  assert.deepEqual(trialAnswer('opencode', ended({ stdout: '{"type":"text","part":{"text":"hi"}}\n' }), ''), { text: 'hi' });
  assert.deepEqual(trialAnswer('codex', ended(), 'from the file'), { text: 'from the file' });
  assert.match(trialAnswer('codex', ended(), '').error, /no answer/);
});

test('a text is not said to be absent from a file that is gone', async () => {
  const check = await checkExpectation({ kind: 'absent', text: 'secret', file: 'deleted.js' }, placed());
  assert.deepEqual(check, { text: '“secret” is not in deleted.js', pass: false, detail: 'File gone.' });
});

test('a case is taken up to its limits and refused past them', () => {
  const limits = require('../shared/src/agent-trials.ts');
  const { TRIAL_NAME_MAX, TRIAL_REQUEST_MAX, TRIAL_TEXT_MAX, TRIAL_EXPECTATIONS_MAX, TRIAL_MINUTES_DEFAULT, TRIAL_MINUTES_MAX } = limits;
  assert.deepEqual([TRIAL_NAME_MAX, TRIAL_REQUEST_MAX, TRIAL_TEXT_MAX, TRIAL_EXPECTATIONS_MAX, TRIAL_MINUTES_DEFAULT, TRIAL_MINUTES_MAX], [80, 8000, 2000, 5, 5, 20]);
  const command = (more = {}) => ({ kind: 'command', command: 'c'.repeat(TRIAL_TEXT_MAX), ...more });
  const draft = (more = {}) => ({ name: 'n'.repeat(TRIAL_NAME_MAX), request: 'r'.repeat(TRIAL_REQUEST_MAX), projectId: 'p', folder: '/f', commit: 'abc', expectations: Array(TRIAL_EXPECTATIONS_MAX).fill(command()), ...more });
  const read = limits.readTrialCase(draft());
  assert.equal(read.expectations[0].minutes, TRIAL_MINUTES_DEFAULT);
  assert.equal(limits.readTrialCase(draft({ expectations: [command({ minutes: TRIAL_MINUTES_MAX })] })).expectations[0].minutes, TRIAL_MINUTES_MAX);
  for (const [more, why] of [
    [{ name: 'n'.repeat(TRIAL_NAME_MAX + 1) }, /longer than 80/],
    [{ request: 'r'.repeat(TRIAL_REQUEST_MAX + 1) }, /longer than 8000/],
    [{ expectations: [command({ command: 'c'.repeat(TRIAL_TEXT_MAX + 1) })] }, /longer than 2000/],
    [{ expectations: Array(TRIAL_EXPECTATIONS_MAX + 1).fill(command()) }, /at most 5/],
    [{ expectations: [command({ minutes: TRIAL_MINUTES_MAX + 1 })] }, /1 to 20 minutes/],
  ])
    assert.throws(() => limits.readTrialCase(draft(more)), why);
});
