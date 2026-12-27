// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// get-github-star (src/main/github-star.ts, src/main/ipc/github.ts): whether the GitHub account in use has
// starred Axiboard's repository, asked with gh's login and, when gh has none, with the one Git keeps for github.com.
const srcPaths = require('../testing/paths');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const cp = require('node:child_process');
const { EventEmitter } = require('node:events');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const pr = require(srcPaths.file('pull-requests'));
const { githubStar, gitToken } = require(srcPaths.file('github-star'));
const { register } = require(srcPaths.file('ipc/github'));
const { REPOSITORY, REPOSITORY_URL, releasePage } = require('../src/common/repository');

const says = (viewerHasStarred) => ({ code: 0, stderr: '', stdout: JSON.stringify({ data: { repository: { viewerHasStarred } } }) });
const SIGNED_OUT = { code: 4, stderr: 'To get started with GitHub CLI, please run:  gh auth login', stdout: '' };
const OFFLINE = { code: 1, stderr: 'error connecting to api.github.com', stdout: '' };

/** The answer with a gh that gives `answers` one after the other, and Git's `token`; with what was asked of them. */
async function ask(answers, token = null) {
  const calls = [];
  let tokens = 0;
  pr.init({
    runGh: async (args, opts) => {
      calls.push({ args, env: opts.env, input: JSON.parse(opts.input) });
      const answer = answers[calls.length - 1];
      if (answer instanceof Error) throw answer;
      return answer;
    },
  });
  const star = await githubStar(async () => {
    tokens += 1;
    return token;
  });
  pr.init();
  return { star, calls, tokens };
}

test("gh's login answers: starred or not, and Git is not asked", async () => {
  const { star, calls, tokens } = await ask([says(true)]);
  assert.equal(star, 'starred');
  assert.equal(tokens, 0);
  assert.equal(calls.length, 1);
  assert.deepEqual(calls[0].args, ['api', 'graphql', '--hostname', 'github.com', '--input', '-']);
  assert.equal(calls[0].env, undefined);
  assert.match(calls[0].input.query, /viewerHasStarred/);
  assert.doesNotMatch(calls[0].input.query, /mutation/, 'it only reads');
  assert.deepEqual(calls[0].input.variables, { owner: 'Axiumine', name: 'axiboard' });
  assert.equal((await ask([says(false)])).star, 'not-starred');
});

test('without a login in gh, the one Git keeps answers, given to that one gh call', async () => {
  const { star, calls } = await ask([SIGNED_OUT, says(true)], 'a-token');
  assert.equal(star, 'starred');
  assert.deepEqual(calls[1].env, { GH_TOKEN: 'a-token' });
  assert.deepEqual(calls[1].args, calls[0].args, 'the token is not among the arguments');
  assert.equal((await ask([SIGNED_OUT, says(false)], 'a-token')).star, 'not-starred');
});

test('no login anywhere, one GitHub refuses, or no gh: no account', async () => {
  const none = await ask([SIGNED_OUT]);
  assert.equal(none.star, 'no-account');
  assert.equal(none.calls.length, 1);
  assert.equal((await ask([SIGNED_OUT, { code: 1, stderr: 'gh: Bad credentials (HTTP 401)', stdout: '' }], 'old')).star, 'no-account');
  const missing = await ask([Object.assign(new Error('no gh'), { code: 'gh-missing' })], 'a-token');
  assert.equal(missing.star, 'no-account');
  assert.equal(missing.tokens, 0, 'without gh there is nothing to give the token to');
});

test('GitHub does not answer: an error, with either login', async () => {
  assert.equal((await ask([OFFLINE])).star, 'error');
  assert.equal((await ask([SIGNED_OUT, OFFLINE], 'a-token')).star, 'error');
  assert.equal((await ask([new Error('gh did not answer within 10 s')])).star, 'error');
});

/** An environment whose Git has `helper` as its only credential helper: never the computer's own. */
function gitEnv(t, helper) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'github-star-'));
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  const config = path.join(home, 'gitconfig');
  fs.writeFileSync(config, helper ? `[credential]\n\thelper = "!f() { ${helper}; }; f"\n` : '');
  return { PATH: process.env.PATH, HOME: home, GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: config };
}

test("Git's token for github.com, from its credential helper", async (t) => {
  assert.equal(await gitToken(gitEnv(t, 'echo username=dev; echo password=a=token')), 'a=token');
});

test('Git without a credential for github.com gives none, and asks nobody', async (t) => {
  const asked = path.join(os.tmpdir(), `github-star-asked-${process.pid}`);
  const askpass = { GIT_ASKPASS: `touch ${asked}`, SSH_ASKPASS: `touch ${asked}` };
  assert.equal(await gitToken({ ...gitEnv(t, ''), ...askpass }), null);
  assert.equal(fs.existsSync(asked), false);
  assert.equal(await gitToken(gitEnv(t, 'echo username=dev; echo password=')), null);
  assert.equal(await gitToken({ PATH: '' }), null, 'no git');
});

test('an input of Git that is gone before it was read is left to the callback, which says there is no token', async (t) => {
  const stdin = Object.assign(new EventEmitter(), { end() {} });
  let done;
  t.mock.method(cp, 'execFile', (_file, _args, _options, callback) => {
    done = callback;
    return { stdin };
  });
  const token = gitToken({});
  assert.doesNotThrow(() => stdin.emit('error', new Error('write EPIPE')));
  done(new Error('spawn git ENOENT'), '');
  assert.equal(await token, null);
});

test('the channel gives the answer', async () => {
  const handlers = {};
  const asIs = (fn) => fn;
  register(
    {
      handle: (channel, fn) => {
        handlers[channel] = fn;
      },
    },
    { guarded: asIs, guardedEvent: asIs },
    () => ({}),
  );
  pr.init({ runGh: async () => says(true) });
  assert.equal(await handlers['get-github-star'](), 'starred');
  pr.init();
});

test('the repository has one address', () => {
  assert.deepEqual(REPOSITORY, { owner: 'Axiumine', name: 'axiboard' });
  assert.equal(REPOSITORY_URL, 'https://github.com/Axiumine/axiboard');
  assert.equal(releasePage('1.2.3'), 'https://github.com/Axiumine/axiboard/releases/tag/v1.2.3');
  assert.equal(releasePage(), 'https://github.com/Axiumine/axiboard/releases/latest');
});
