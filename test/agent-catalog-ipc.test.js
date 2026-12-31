// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What a window asks of the catalog of ready agents and of the files of a skill (src/main/agents/catalog-ipc.ts), over
// the real agents: every argument of a page is checked, and a refusal is an `{ error }`.
const test = require('node:test');
const assert = require('node:assert/strict');
const paths = require('../testing/paths');
const { fakeIpc } = require('../testing/fake-ipc');
const { createAgentWorld } = require('./helpers/agent-tools-rig');

const { registerAgentCatalog } = require(paths.file('src/main/agents/catalog-ipc.ts'));

function setup() {
  const world = createAgentWorld();
  const ipc = fakeIpc();
  registerAgentCatalog(ipc.ipcMain, world.agents);
  return { ...world, ask: ipc.invoke };
}

test('the list, a page of an agent, a skill and a file of it are answered', () => {
  const { ask, agents } = setup();
  assert.equal(ask('get-agent-catalog').agents.length, 3);
  assert.equal(ask('get-catalog-agent', 'economist').name, 'Economist');
  const skill = ask('get-catalog-skill', 'double-check');
  assert.match(skill.body, /^# Double check/);
  assert.equal('words' in skill, false, 'the texts of its files are asked one at a time');
  assert.match(ask('get-catalog-skill-file', 'double-check', 'references/list.md').text, /\S/);
  assert.deepEqual(agents.store.list(), [], 'reading the catalog makes no profile');
});

test('adopting makes the profile once, and the files of its skills are read from it', () => {
  const { ask, agents } = setup();
  const made = ask('adopt-catalog-agent', 'debugger');
  assert.deepEqual([made.catalogId, made.origin, made.firstUsedAt], ['debugger', 'catalog', null]);
  assert.equal(ask('adopt-catalog-agent', 'debugger').id, made.id);
  assert.equal(agents.store.list().length, 1);
  const skill = agents.knowledge.skillBook.named(made.id, 'double-check');
  const listed = ask('get-catalog-skill-file', 'double-check', 'scripts/check.sh').text;
  assert.equal(ask('get-agent-skill-file', skill.id, 'scripts/check.sh', false).text, listed);
  assert.equal(ask('get-agent-skill-file', skill.id, 'scripts/check.sh').text, listed, 'the one in use unless said');
  assert.deepEqual(ask('get-agent-skill-file', skill.id, 'scripts/check.sh', true), { error: 'This skill has no such file.' }, 'nothing waits');
});

test('what a page sends wrong is refused with a reason', () => {
  const { ask, agents } = setup();
  const notText = 'This is not a text of the list.';
  for (const value of [undefined, '', 7, 'x'.repeat(201), ['debugger']]) {
    for (const channel of ['get-catalog-agent', 'get-catalog-skill', 'adopt-catalog-agent']) assert.deepEqual(ask(channel, value), { error: notText }, channel);
    assert.deepEqual(ask('get-catalog-skill-file', 'double-check', value), { error: notText });
    assert.deepEqual(ask('get-agent-skill-file', value, 'a.md'), { error: notText });
  }
  assert.deepEqual(ask('adopt-catalog-agent', '../debugger'), { error: 'There is no such agent in the catalog.' });
  assert.deepEqual(ask('get-catalog-skill-file', 'double-check', '../../catalog.json'), { error: 'This skill has no such file.' });
  assert.deepEqual(agents.store.list(), []);
});
