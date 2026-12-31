// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The changes of the agent profiles (src/main/agents/service.ts, new-profile.ts, figures.ts) on a store of their own,
// with what they are told of the computer and of the open sessions.
const test = require('node:test');
const assert = require('node:assert/strict');
const paths = require('../testing/paths');
const { profilesWorld, link } = require('../testing/agent-profiles-world');

const { CHANGED } = require(paths.file('src/main/agents/service.ts'));

test('a blank agent takes the user’s CLI, the next free name and the last place, and the windows hear of it', () => {
  const { agents, events } = profilesWorld({ usual: 'codex' });
  const first = agents.create({});
  const second = agents.create({});
  assert.deepEqual([first.name, first.slug, first.cli, first.origin, first.approved, first.sortOrder], ['New agent', 'new-agent', 'codex', 'user', true, 0]);
  assert.deepEqual([second.name, second.slug, second.sortOrder], ['New agent 2', 'new-agent-2', 1]);
  assert.deepEqual(events, [
    [CHANGED, first.id],
    [CHANGED, second.id],
  ]);
});

test('a ready agent takes its text, and the one worth another CLI takes it only when one is on', () => {
  const reviewer = profilesWorld().agents.create({ templateId: 'reviewer' });
  assert.deepEqual([reviewer.name, reviewer.cli, reviewer.origin, reviewer.icon], ['Reviewer', 'codex', 'template', 'search']);
  assert.match(reviewer.instructions, /^# Reviewer/);
  assert.equal(profilesWorld({ enabled: ['claude'] }).agents.create({ templateId: 'reviewer' }).cli, 'claude');
  const writer = profilesWorld().agents.create({ templateId: 'test-writer', name: 'Mine' });
  assert.deepEqual([writer.name, writer.cli, writer.color], ['Mine', 'claude', 'green']);
  assert.throws(() => profilesWorld().agents.create({ templateId: 'none' }), /no such template/);
  assert.equal(profilesWorld().agents.templates().length, 6);
});

test('an agent a session wrote is approved by the yes to its text, and keeps the limit it was given', () => {
  const { agents } = profilesWorld();
  const made = agents.createBySession({ name: 'Fernwood Shop guide', instructions: 'Answer.' }, ['read']);
  const kept = agents.store.get(made.id);
  assert.deepEqual([kept.origin, kept.approved, kept.toolGroups], ['session', true, ['read']]);
  assert.equal(agents.revisions(made.id)[0].by, 'session');
});

test('only instructions that change make a revision, and it says who wrote it', () => {
  const { agents } = profilesWorld();
  const { id } = agents.create({ instructions: 'one' });
  assert.equal(agents.update(id, { role: 'r', instructions: 'one' }).revision, 1);
  assert.equal(agents.update(id, { instructions: 'two' }, 'session').revision, 2);
  assert.deepEqual(
    agents.revisions(id).map((one) => [one.revision, one.instructions, one.by]),
    [
      [2, 'two', 'session'],
      [1, 'one', 'user'],
    ],
  );
});

test('restoring an earlier revision makes it a new one; the text that is there already changes nothing', () => {
  const { agents, events } = profilesWorld();
  const { id } = agents.create({ instructions: 'one' });
  agents.update(id, { instructions: 'two' });
  const back = agents.restore(id, 1);
  assert.deepEqual([back.revision, back.instructions], [3, 'one']);
  const told = events.length;
  assert.equal(agents.restore(id, 1).revision, 3);
  assert.equal(events.length, told);
  assert.throws(() => agents.restore(id, 9), /no such revision/);
  assert.throws(() => agents.restore('none', 1), /no such agent/);
});

test('a new name makes a slug none of the others has; another CLI leaves the old one’s model and effort behind', () => {
  const { agents } = profilesWorld();
  const { id } = agents.create({ name: 'Same', model: 'opus', effort: 'max' });
  agents.create({ name: 'Other' });
  const renamed = agents.update(id, { name: 'Other' });
  assert.deepEqual([renamed.slug, renamed.model, renamed.effort], ['other-2', 'opus', 'max']);
  const moved = agents.update(id, { cli: 'codex' });
  assert.deepEqual([moved.model, moved.effort], ['', '']);
  assert.equal(agents.update(id, { cli: 'codex', model: 'm' }).model, 'm');
  assert.throws(() => agents.update(id, { effort: 'nothing' }), /Invalid effort/);
  assert.throws(() => agents.update('none', {}), /no such agent/);
});

test('only a Claude account of this computer can be chosen; one forgotten since does not stop other changes', () => {
  const { agents, accounts } = profilesWorld({ accounts: ['work'] });
  assert.throws(() => agents.create({ claudeConfigDir: '/tmp/elsewhere' }), /not known/);
  const { id } = agents.create({ claudeConfigDir: 'work' });
  accounts.delete('work');
  assert.equal(agents.update(id, { role: 'still editable' }).claudeConfigDir, 'work');
  assert.throws(() => agents.update(id, { claudeConfigDir: 'work' }), /not known/);
});

test('an imported agent is approved by the user, and a copy of one that is not waits for it too', () => {
  const { agents } = profilesWorld();
  const made = agents.create({ name: 'Imported' });
  agents.store.save({ ...made, approved: false, origin: 'import' });
  const copy = agents.duplicate(made.id);
  assert.deepEqual([copy.name, copy.slug, copy.approved, copy.origin, copy.sortOrder], ['Imported copy', 'imported-copy', false, 'user', 1]);
  assert.equal(agents.duplicate(made.id).name, 'Imported copy 2');
  assert.equal(agents.approve(made.id).approved, true);
});

test('the copy of a long name keeps within the limit and stays different', () => {
  const { agents } = profilesWorld();
  const { id } = agents.create({ name: 'x'.repeat(60) });
  assert.equal(agents.duplicate(id).name, `${'x'.repeat(55)} copy`);
  assert.equal(agents.duplicate(id).name, `${'x'.repeat(55)} co 2`);
});

test('moving an agent keeps the places of those of the other status', () => {
  const { agents } = profilesWorld();
  const [a, b, c] = ['a', 'b', 'c'].map((name) => agents.create({ name }));
  assert.equal(agents.setStatus(b.id, 'archived').status, 'archived');
  const names = () => agents.rows().map((row) => row.name);
  agents.move(c.id, 0);
  assert.deepEqual(names(), ['c', 'b', 'a']);
  agents.move(c.id, 99);
  assert.deepEqual(names(), ['a', 'b', 'c']);
  agents.move(b.id, 5);
  assert.deepEqual(names(), ['a', 'b', 'c']);
  assert.throws(() => agents.move('none', 0), /no such agent/);
  assert.ok(a.id);
});

test('deleting tells how many tasks were paused, and reads the tasks again only when one was', () => {
  const { agents, database, paused, events } = profilesWorld();
  const [a, b] = [agents.create({}), agents.create({})];
  database.prepare('INSERT INTO schedules (id, name, prompt, every, created, agentProfileId) VALUES (?, ?, ?, ?, ?, ?)').run('s', 's', 'p', 'day', 'c', a.id);
  assert.equal(agents.rows()[0].scheduled, true);
  assert.equal(agents.remove(a.id), 1);
  assert.equal(agents.remove(b.id), 0);
  assert.equal(paused(), 1);
  assert.deepEqual(events.at(-1), [CHANGED, b.id]);
  assert.throws(() => agents.remove(a.id), /no such agent/);
});

test('the list carries the figures of the open sessions and never the instructions', () => {
  const { agents, open } = profilesWorld();
  const { id } = agents.create({ instructions: 'private' });
  agents.create({ name: 'Idle' });
  for (const sessionId of ['s1', 's2', 's3']) agents.store.links.linkSession(link(sessionId, id));
  open.push({ sessionId: 's1', attention: true }, { sessionId: 's2', attention: false }, { sessionId: 'no-agent', attention: true });
  const [mine, idle] = agents.rows();
  assert.equal('instructions' in mine, false);
  assert.deepEqual(mine.figures, { memory: 0, proposals: 0, skills: 0, actions: 0, sessions: 3, running: 2, attention: 1 });
  assert.deepEqual(idle.figures, { memory: 0, proposals: 0, skills: 0, actions: 0, sessions: 0, running: 0, attention: 0 });
});

test('a page of sessions says which run and which ask; one of a deleted agent has no CLI any more', () => {
  const { agents, open } = profilesWorld({ titles: { s2: 'Fix the cart' } });
  const { id } = agents.create({});
  agents.store.links.linkSession(link('s1', id, { choices: null }));
  agents.store.links.linkSession(link('s2', id));
  open.push({ sessionId: 's2', attention: true });
  const page = agents.sessions(id, 0);
  assert.equal(page.total, 2);
  assert.deepEqual(
    page.rows.map((row) => [row.sessionId, row.title, row.cli, row.model, row.running, row.attention]),
    [
      ['s2', 'Fix the cart', 'claude', 'opus', true, true],
      ['s1', '', null, '', false, false],
    ],
  );
});

test('the default agent of a project or of a track is an active agent of a place that exists', () => {
  const { agents } = profilesWorld();
  const { id } = agents.create({});
  agents.setDefault('project', 'p1', id);
  agents.setDefault('track', 't1', id);
  assert.deepEqual(agents.defaults('p1'), { project: id, tracks: { t1: id } });
  agents.setDefault('track', 't1', null);
  assert.deepEqual(agents.defaults('p1'), { project: id, tracks: {} });
  assert.throws(() => agents.setDefault('project', 'gone', id), /no such project/);
  assert.throws(() => agents.setDefault('track', 'gone', id), /no such track/);
  assert.throws(() => agents.setDefault('project', 'p1', 'none'), /no such agent/);
  agents.setStatus(id, 'archived');
  assert.throws(() => agents.setDefault('project', 'p1', id), /archived/);
});
