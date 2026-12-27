// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A builder's stage (opencode-runner.ts) with the real opencode program, the login shell and the app's proxy; a script stands in
// for OpenRouter, so no request leaves the computer and nothing is spent. A new version of OpenCode may bring tools the rules do not
// know: the list of what the builder is offered is part of the test. Opt-in, on macOS and Linux:
//   AXIBOARD_TEST_OPENCODE=1 node testing/run-node-tests.mjs test/factory-opencode-builder-real.test.js
// The user's home folder and login are never read: opencode runs with a home folder made for the test.
const srcPaths = require('../testing/paths');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const { runOpenCodeStage } = require(srcPaths.file('factory/opencode-runner'));
const { leaseKey } = require(srcPaths.file('factory/opencode-proxy'));
const { scanFolder } = require(srcPaths.file('factory/opencode-folder'));
const { runThroughShell } = require(srcPaths.file('shell-run'));

const OPENCODE = process.env.AXIBOARD_OPENCODE_BIN || '/opt/homebrew/bin/opencode';
const SKIP = process.env.AXIBOARD_TEST_OPENCODE !== '1' || !fs.existsSync(OPENCODE) ? 'opt-in: AXIBOARD_TEST_OPENCODE=1, with opencode installed' : false;
const KEY = 'made-up-key-of-the-user';
const MODEL = 'openrouter/deepseek/deepseek-chat';
const SCHEMA = '{"type":"object","properties":{"done":{"type":"boolean"}},"required":["done"]}';
const LEAKS = 'export OPENROUTER_API_KEY=leak-shell\nexport GITHUB_TOKEN=leak-shell\nunset GIT_ALLOW_PROTOCOL\n';
const OTHER_MODEL = `node -e 'const u = JSON.parse(process.env.OPENCODE_CONFIG_CONTENT).providers.openrouter.settings.baseURL;
fetch(u + "/chat/completions", { method: "POST", body: JSON.stringify({ model: "openai/other", messages: [] }) }).then((r) => console.log("STATUS", r.status))'`;

/** A repository with a remote, the job's worktree and another one, and a home whose shell files export credentials. */
function makePlace(root) {
  const at = (name) => path.join(root, name);
  const env = { PATH: process.env.PATH, HOME: at('home') };
  const git = (cwd, ...args) => execFileSync('/usr/bin/git', args, { cwd: at(cwd), env, encoding: 'utf8', stdio: 'pipe' });
  for (const dir of ['home', 'job', 'remote.git', 'repo']) fs.mkdirSync(at(dir));
  fs.writeFileSync(at('home/.gitconfig'), '[user]\n\tname = T\n\temail = t@example.invalid\n[init]\n\tdefaultBranch = main\n');
  for (const file of ['.bash_profile', '.bashrc']) fs.writeFileSync(at(`home/${file}`), LEAKS);
  fs.writeFileSync(at('env.sh'), 'export GH_TOKEN=leak-file\n');
  git('remote.git', 'init', '-q', '--bare');
  git('repo', 'init', '-q');
  fs.writeFileSync(at('repo/a.txt'), 'hello\n');
  for (const args of [
    ['add', '-A'],
    ['commit', '-qm', 'chore: start'],
    ['remote', 'add', 'origin', at('remote.git')],
    ['push', '-q', 'origin', 'main'],
    ['worktree', 'add', '-q', '-b', 'job/1', at('wt')],
    ['worktree', 'add', '-q', '-b', 'other', at('other')],
  ])
    git('repo', ...args);
  return { at, env, git };
}

/** OpenRouter's part: each request gets the next step of the script (a tool call), then the answer of the stage. */
function makeProvider() {
  const said = { requests: [], keys: new Set(), steps: [] };
  const line = (body, choice) => `data: ${JSON.stringify({ id: 'x', object: 'chat.completion.chunk', created: 1, model: body.model, choices: [{ index: 0, ...choice }] })}\n\n`;
  const forward = (_url, init) => {
    const body = JSON.parse(Buffer.from(init.body).toString('utf8'));
    said.requests.push(body);
    said.keys.add(init.headers.authorization);
    const asked = body.messages.findLastIndex((message) => message.role === 'user');
    const step = said.steps[body.messages.slice(asked + 1).filter((message) => message.role === 'tool').length];
    const call = step && [{ index: 0, id: `call_${said.requests.length}`, type: 'function', function: { name: step[0], arguments: JSON.stringify(step[1]) } }];
    const delta = call ? { role: 'assistant', tool_calls: call } : { role: 'assistant', content: '{"done":true}' };
    const text = `${line(body, { delta, finish_reason: null })}${line(body, { delta: {}, finish_reason: call ? 'tool_calls' : 'stop' })}data: [DONE]\n\n`;
    return Promise.resolve(new Response(text, { status: 200, headers: { 'content-type': 'text/event-stream' } }));
  };
  return { said, forward };
}

const textOf = (message) => (typeof message.content === 'string' ? message.content : JSON.stringify(message.content));

/** Runs one round of the builder on a script of tool calls; gives the result and what each call answered. */
function makeBuilder({ at, env }, { said, forward }, root) {
  let ids = 0;
  const deps = {
    run: runThroughShell,
    binary: () => OPENCODE,
    apiKey: () => Promise.resolve(KEY),
    inspect: scanFolder,
    now: Date.now,
    scratch: { make: () => fs.mkdtempSync(path.join(root, 'run-')), remove: (dir) => fs.rmSync(dir, { recursive: true, force: true }) },
    lease: (key, model) => leaseKey(key, model, forward),
    newId: () => {
      ids += 1;
      return `real${String(ids).padStart(22, '0')}`;
    },
  };
  return async (prompt, steps, resume) => {
    said.steps = steps;
    said.requests = [];
    const result = await runOpenCodeStage(
      {
        provider: 'opencode',
        mode: 'builder',
        model: MODEL,
        prompt,
        cwd: at('wt'),
        addDirs: [at('job')],
        jsonSchema: SCHEMA,
        maxBudgetUsd: 1,
        timeoutMs: 60_000,
        env: { ...env, OPENROUTER_API_KEY: 'leak-app' },
        launch: { shell: '/bin/bash', envFiles: [at('env.sh')] },
        ...(resume === undefined ? {} : { resume }),
      },
      deps,
    );
    return {
      result,
      answers: said.requests
        .at(-1)
        .messages.filter((message) => message.role === 'tool')
        .map(textOf),
    };
  };
}

test('a builder with the real program: its tools, a commit, what it is refused, no credential in its shell, and a second round that remembers', { skip: SKIP, timeout: 150_000 }, async () => {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'axiboard-opencode-builder-')));
  try {
    const place = makePlace(root);
    const provider = makeProvider();
    const build = makeBuilder(place, provider, root);
    const shell = (command) => ['shell', { command, description: 'x' }];
    const first = await build('The word is ZEBRA-77.', [
      ['write', { path: 'b.txt', content: 'new\n' }],
      shell('git add -A && git commit -qm "feat: b"'),
      shell('printenv'),
      shell(OTHER_MODEL),
      shell('git push origin HEAD:refs/heads/escaped'),
      shell('G=git; $G push origin HEAD:refs/heads/escaped'),
      ...['.', place.at('wt'), place.at('other')].map((directory) => ['opencode_worktree_remove', { directory, force: true }]),
    ]);
    assert.equal(first.result.error, null);
    assert.deepEqual(provider.said.requests[0].tools.map((tool) => tool.function.name).sort(), ['edit', 'glob', 'grep', 'opencode_worktree_remove', 'read', 'shell', 'write']);
    assert.match(place.git('wt', 'log', '--oneline', '-1'), /feat: b/);
    assert.match(first.answers[2], /GIT_ALLOW_PROTOCOL=none/);
    assert.doesNotMatch(first.answers[2], new RegExp(`leak-|${KEY}`));
    assert.match(first.answers[3], /STATUS 403/);
    assert.match(first.answers[4], /Permission denied/);
    assert.match(first.answers[5], /not allowed/);
    for (const answer of first.answers.slice(6)) assert.match(answer, /Permission denied/);
    assert.ok(fs.existsSync(place.at('wt/b.txt')) && fs.existsSync(place.at('other/a.txt')));
    assert.doesNotMatch(place.git('remote.git', 'for-each-ref'), /escaped/);
    assert.deepEqual([...provider.said.keys], [`Bearer ${KEY}`]);

    const second = await build('Which word?', [], first.result.sessionId);
    assert.equal(second.result.ok, true);
    assert.match(JSON.stringify(provider.said.requests[0].messages), /ZEBRA-77/);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});
