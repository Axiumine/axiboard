// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A new agent drafted from a description (src/main/agents/learn-new-agent.ts) or from a project's repository
// (learn-project.ts): what of the computer is sent, and nothing made until the user says so.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { learnWorld, TOKEN } = require('./helpers/agent-learn-world');

const PROJECT = { kind: 'project', projectId: 'p1' };

function folder(t, name, files = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'learn-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const dir = path.join(root, name);
  fs.mkdirSync(dir);
  for (const [file, text] of Object.entries(files)) fs.writeFileSync(path.join(dir, file), text);
  return dir;
}

function projectWorld(folders, more = {}) {
  const world = learnWorld(more);
  world.deps.project = (id) => (id === 'p1' ? { name: 'Tidewater API', folders } : null);
  return world;
}

const partNames = (user) => [...user.matchAll(/----- BEGIN (.+) \S+ -----/g)].map((found) => found[1]);

test('a description gives two or three questions, then a draft, with no session and no project', async () => {
  const world = learnWorld();
  const { result } = await world.ask({ kind: 'questions', description: `  Deploys with ${TOKEN}  ` }, { questions: ['Where?', '', 'When?', 'A fourth is left out'] });
  assert.deepEqual(result, { kind: 'questions', questions: ['Where?', 'When?'] });
  const [{ question }] = world.questions;
  assert.deepEqual([question.cli, question.model, question.effort], ['codex', '', '']);
  assert.ok(!('askedFor' in question));
  assert.ok(!question.user.includes(TOKEN));
  await assert.rejects(world.ask({ kind: 'questions', description: 'x' }, { questions: [''] }), /not in the expected form/);
  await assert.rejects(world.ask({ kind: 'questions', description: 'x' }, { questions: [] }), /not in the expected form/);
});

test('an agent is drafted from the description and the answers, without what is not seen', async () => {
  const world = learnWorld();
  const answers = [
    { question: 'Where?', answer: `On staging, key ${TOKEN}` },
    { question: 'When?', answer: '  ' },
  ];
  const request = { kind: 'draft', description: 'A deployer', answers, cli: 'claude' };
  const { result } = await world.ask(request, { name: 'Deployer', role: 'Ships', instructions: 'Deploy.\u{e0049}\n\nNever on Friday.' });
  assert.deepEqual(result, { kind: 'draft', name: 'Deployer', role: 'Ships', instructions: 'Deploy.\n\nNever on Friday.' });
  const { user, cli } = world.questions[0].question;
  assert.equal(cli, 'claude');
  assert.match(user, /Question: Where\?\nAnswer: On staging, key /);
  assert.match(user, /Question: When\?\nAnswer: \(no answer\)/);
  assert.ok(!user.includes(TOKEN));
  await assert.rejects(world.ask(request, { name: '', instructions: 'x' }), /not in the expected form/);
  await assert.rejects(world.ask(request, { name: 'x', instructions: 4 }), /not in the expected form/);
});

test('an agent is not drafted without a description', async () => {
  const world = learnWorld();
  for (const description of [undefined, '   ', 4]) await assert.rejects(world.learning.prepare({ kind: 'questions', description }), /Describe the agent first/);
});

test('from a project, only its instruction files and manifests, history and graph are sent, masked and each once', async (t) => {
  const managed = '<!-- axiboard:managed -->\nPrivate brief of Axiboard\n<!-- /axiboard:managed -->\n';
  const shop = folder(t, 'fernwood', {
    'CLAUDE.md': `${managed}Use pnpm. Token ${TOKEN}\n`,
    'package.json': '{"scripts":{"test":"vitest"}}',
    '.env': 'SECRET=never read',
    'local.sh': 'never read either',
    Makefile: 'x'.repeat(600 * 1024),
  });
  fs.copyFileSync(path.join(shop, 'CLAUDE.md'), path.join(shop, 'AGENTS.md'));
  fs.writeFileSync(path.join(shop, '..', 'outside.md'), 'outside the folder');
  fs.symlinkSync(path.join(shop, '..', 'outside.md'), path.join(shop, 'README.md'));
  fs.mkdirSync(path.join(shop, 'go.mod'));
  const world = projectWorld([shop], { history: async () => `2026-01-02 Move ${shop}/src to lib`, graph: async () => Promise.reject(new Error('no graph')) });
  world.deps.project = () => ({ name: 'Fernwood Shop', folders: [shop] });
  world.deps.latestSession = () => 's1';
  await world.ask(PROJECT, { name: 'x', commands: [], memories: [] });
  const { user, askedFor } = world.questions[0].question;
  assert.deepEqual(partNames(user), ['fernwood/CLAUDE.md', 'fernwood/package.json', 'fernwood/git history']);
  assert.equal(askedFor, 's1');
  for (const hidden of [TOKEN, 'Private brief', 'never read', 'outside the folder', shop]) assert.ok(!user.includes(hidden), hidden);
  assert.match(user, /2026-01-02 Move fernwood\/src to lib/);
});

test('at most four folders are read, and what a question holds goes to the files before history and graph', async (t) => {
  const long = (mark) => `${mark} `.repeat(3000);
  const folders = ['one', 'two', 'three', 'four', 'five'].map((name) => folder(t, name, { 'CLAUDE.md': long(`${name}-claude`), 'README.md': long(`${name}-readme`) }));
  const world = projectWorld(folders, { history: async (dir) => `history of ${path.basename(dir)}`, graph: async () => 'graph' });
  world.deps.project = () => ({ name: 'Tidewater API', folders });
  await world.ask(PROJECT, { name: 'x', commands: [], memories: [] });
  const { user } = world.questions[0].question;
  const names = partNames(user);
  assert.ok(names.every((name) => !name.startsWith('five/') && !name.endsWith('history')));
  assert.equal(names.length, 7);
  assert.ok(user.length < 52_000, `sent ${user.length} characters`);
  assert.match(user, /\[cut\]/);
});

test('a project that is not there, or with nothing to read, asks nothing', async (t) => {
  const world = projectWorld([folder(t, 'empty')]);
  await assert.rejects(world.learning.prepare({ ...PROJECT, projectId: 'gone' }), /no such project/);
  world.deps.history = async () => Promise.reject(new Error('not a repository'));
  await assert.rejects(world.learning.prepare(PROJECT), /Nothing to read was found/);
});

test('the history of a real repository is sent', async (t) => {
  const dir = folder(t, 'lantern-infra');
  const env = { ...process.env, HOME: dir, GIT_CONFIG_GLOBAL: os.devNull, GIT_CONFIG_NOSYSTEM: '1' };
  // eslint-disable-next-line sonarjs/no-os-command-from-path -- the user's own Git, in a temporary folder
  const git = (...args) => execFileSync('git', ['-c', 'user.name=T', '-c', 'user.email=t@example.test', ...args], { cwd: dir, env, encoding: 'utf8' });
  git('init', '-q');
  git('commit', '-q', '--allow-empty', '--no-gpg-sign', '-m', 'Add the load balancer');
  // eslint-disable-next-line sonarjs/no-os-command-from-path -- the user's own Git, in a temporary folder
  const world = projectWorld([dir], { history: async (where) => execFileSync('git', ['log', '--pretty=format:%s'], { cwd: where, env, encoding: 'utf8' }) });
  world.deps.project = () => ({ name: 'lantern-infra', folders: [dir] });
  await world.ask(PROJECT, { name: 'x', commands: [], memories: [] });
  assert.match(world.questions[0].question.user, /Add the load balancer/);
});

const DRAFTED = {
  name: 'Shop keeper',
  role: 'Keeps the shop',
  instructions: 'Keep it small.',
  commands: [
    { command: 'pnpm test', purpose: 'run the tests', source: 'fernwood/package.json' },
    { command: 'pnpm lint', purpose: 'lint', source: 'fernwood/package.json' },
    { command: 'rm -rf /', purpose: 'made up', source: 'somewhere else' },
    { command: '', purpose: 'empty', source: 'fernwood/package.json' },
  ],
  memories: [
    { text: 'Uses pnpm', kind: 'preference', source: 'fernwood/package.json' },
    { text: 'Has a cart', kind: 'lesson', source: 'fernwood/package.json' },
    { text: 'Sells plants', kind: 'other', source: 'fernwood/package.json' },
    { text: 'No source', kind: 'fact', source: '' },
  ],
};

async function drafted(t) {
  const shop = folder(t, 'fernwood', { 'package.json': '{}' });
  const world = projectWorld([shop]);
  world.deps.project = (id) => (world.projects.has(id) ? { name: 'Fernwood Shop', folders: [shop] } : null);
  return { world, ...(await world.ask(PROJECT, DRAFTED)) };
}

test('commands and memories that name no part that was sent are left out of the draft', async (t) => {
  const { world, result } = await drafted(t);
  assert.deepEqual(
    result.commands.map((one) => one.command),
    ['pnpm test', 'pnpm lint'],
  );
  assert.deepEqual(
    result.memories.map((one) => [one.text, one.kind]),
    [
      ['Uses pnpm', 'preference'],
      ['Has a cart', 'lesson'],
      ['Sells plants', 'fact'],
    ],
  );
  assert.deepEqual(world.created, []);
});

test('Create makes the agent with the words as corrected, and only what was ticked', async (t) => {
  const { world, jobId } = await drafted(t);
  const { profileId } = world.learning.apply(jobId, { kind: 'create', name: 'Shopper', role: 'Sells', commands: [1], memories: [0, 2] });
  assert.deepEqual(world.created, [{ name: 'Shopper', role: 'Sells', instructions: 'Keep it small.\n\n## Commands\n- `pnpm lint`: lint (from fernwood/package.json)' }]);
  const saved = world.memories.list(profileId);
  assert.deepEqual(saved.map((entry) => entry.text).sort(), ['Sells plants', 'Uses pnpm']);
  for (const entry of saved) assert.deepEqual([entry.state, entry.by, entry.projectId, entry.evidence], ['active', 'learn', 'p1', ['source: fernwood/package.json']]);
  assert.deepEqual(world.changed, [profileId]);
});

test('Create without a name, or for a project deleted meanwhile, makes no agent', async (t) => {
  const { world, jobId } = await drafted(t);
  const choice = { kind: 'create', name: ' ', role: '', commands: [], memories: [0] };
  assert.throws(() => world.learning.apply(jobId, choice), /not in the expected form/);
  world.projects.delete('p1');
  assert.throws(() => world.learning.apply(jobId, { ...choice, name: 'x' }), /no such project/);
  assert.deepEqual(world.created, []);
});
