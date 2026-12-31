// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What is counted of a skill (src/main/agents/skill-facts.ts): its uses, and the steps of its text that no longer work.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const paths = require('../testing/paths');
const { agentWorld } = require('./helpers/agent-knowledge-world');

const { ActivityStore } = require(paths.file('src/main/activity/store.ts'));
const { gistOf } = require(paths.file('src/main/activity/targets.ts'));
const { invalidSteps, skillsWithFacts } = require(paths.file('src/main/agents/skill-facts.ts'));

const DAY = 24 * 60 * 60 * 1000;
const NOW = Date.parse('2026-03-10T00:00:00.000Z');
const ago = (days) => new Date(NOW - days * DAY).toISOString();

const indexActivity = (db) => new ActivityStore(db);

function setup({ activity = true, folders = {} } = {}) {
  const world = agentWorld();
  if (activity) indexActivity(world.db);
  world.link('s1', 'a', 'shop');
  world.link('other', 'b', 'shop');
  const deps = { db: world.db, foldersOf: (projectId) => folders[projectId] ?? [], nowMs: () => NOW };
  let calls = 0;
  const act = ({ sessionId = 's1', tool = 'Bash', target = '', command = '', state = 'ok', at = ago(0) }) => {
    world.db.prepare('INSERT INTO activity_actions (fileId, sessionId, callId, at, tool, target, gist, state) VALUES (1, ?, ?, ?, ?, ?, ?, ?)').run(sessionId, `c${++calls}`, at, tool, target, command ? gistOf(command) : null, state);
  };
  return { ...world, deps, act };
}
const skill = (name, more = {}) => ({ name, body: '', source: '', files: [], used: 0, lastUsedAt: null, ...more });
const citing = (body, more = {}) => ({ body, source: '', files: [], ...more });
const facts = (deps, one) => skillsWithFacts(deps, { id: 'a', slug: 'ann' }, [one])[0];

test('the uses of a skill are those of its agent: by its name, or by reading its file, on any system', () => {
  const { deps, act } = setup();
  act({ tool: 'Skill', target: 'ann:test', at: ago(3) });
  act({ tool: 'Read', target: '~/data/agent-skills/a/abc/skills/test/SKILL.md', at: ago(2) });
  act({ tool: 'Read', target: 'C:\\data\\agent-skills\\a\\abc\\skills\\test\\SKILL.md', at: ago(1) });
  act({ tool: 'Skill', target: 'ann:test', sessionId: 'other' });
  const got = facts(deps, skill('test', { used: 2, lastUsedAt: ago(9) }));
  assert.deepEqual([got.used, got.lastUsedAt], [5, ago(1)]);
});

test('a skill is not counted for the reads of another whose name holds its own', () => {
  const { deps, act } = setup();
  act({ tool: 'Read', target: '/d/agent-skills/a/abc/skills/test-release/SKILL.md' });
  act({ tool: 'Read', target: '/d/agent-skills/a/abc/skills/smoke-test/SKILL.md' });
  assert.deepEqual([facts(deps, skill('test')).used, facts(deps, skill('test-release')).used], [0, 1]);
});

test('with no activity index only the reads of the tool count', () => {
  const { deps } = setup({ activity: false });
  const got = facts(deps, skill('test', { used: 1, lastUsedAt: ago(1), body: '`npm run build`' }));
  assert.deepEqual([got.used, got.lastUsedAt, got.invalid], [1, ago(1), []]);
});

test('an error of the database that is not a missing table is not hidden', () => {
  const broken = {
    prepare: () => {
      throw new Error('disk I/O error');
    },
  };
  assert.throws(() => facts({ db: broken, foldersOf: () => [], nowMs: () => NOW }, skill('test')), /disk I\/O/);
});

test('a command that only fails, three times over two days, is told', () => {
  const { deps, act } = setup();
  const invalid = () => invalidSteps(deps, 'a', citing('Then `npm run e2e` and `./ship.sh`, not `ls` nor `vim x`.'));
  act({ command: 'npm run e2e', state: 'error', at: ago(5) });
  act({ command: 'npm run e2e', state: 'error', at: ago(4) });
  assert.deepEqual(invalid(), [], 'two failures are not enough');
  act({ command: 'npm run e2e', state: 'error', at: ago(3) });
  act({ command: './ship.sh', state: 'error', at: ago(1) });
  act({ command: './ship.sh', state: 'error', at: ago(1) });
  act({ command: './ship.sh', state: 'error', at: ago(1) });
  assert.deepEqual(invalid(), ['command keeps failing: npm run e2e'], 'a failure of yesterday is too fresh');
  act({ command: 'npm run e2e', state: 'ok', at: ago(0) });
  assert.deepEqual(invalid(), []);
});

test('only the failures since it last worked count', () => {
  const { deps, act } = setup();
  act({ command: 'make all', state: 'error', at: ago(9) });
  act({ command: 'make all', state: 'ok', at: ago(8) });
  act({ command: 'make all', state: 'error', at: ago(5) });
  act({ command: 'make all', state: 'error', at: ago(4) });
  assert.deepEqual(invalidSteps(deps, 'a', citing('`make all`')), []);
});

test('a file and a script that are gone from the projects the agent worked in are told', (t) => {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'skill-facts-'));
  t.after(() => fs.rmSync(folder, { recursive: true, force: true }));
  fs.mkdirSync(path.join(folder, 'src'));
  fs.writeFileSync(path.join(folder, 'package.json'), JSON.stringify({ scripts: { build: 'x' } }));
  const { deps } = setup({ folders: { shop: [folder] } });
  const body = 'Edit src/gone.ts, then `npm run build` and `npm run deploy`.';
  assert.deepEqual(invalidSteps(deps, 'a', citing(body)), ['file not found: src/gone.ts', 'script not found: npm run deploy']);
  assert.deepEqual(invalidSteps(deps, 'nobody', citing(body)), [], 'an agent that worked nowhere');
  const own = { files: [{ path: 'src/gone.ts' }] };
  assert.deepEqual(invalidSteps(deps, 'a', citing('Read `./src/gone.ts` and `src/other.ts`.', own)), ['file not found: src/other.ts'], 'a file the skill brings is there');
  assert.deepEqual(invalidSteps(deps, 'a', citing(body, { source: 'https://example.com/skills/ship' })), [], 'the paths of a skill written for everyone are examples');
});
