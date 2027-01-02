// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The JSON files of the agents and of the squads (src/main/agents/agents-file), through the channels of a window: what
// is written, what a file would bring and is shown, what is written of it, and what is refused with its reason.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const paths = require('../testing/paths');
const { setup, TOKEN } = require('./helpers/agent-package-world');
const { createAgentWorld } = require('./helpers/agent-tools-rig');

const { AgentCatalog } = require(paths.file('src/main/agents/catalog.ts'));
const { AgentsFiles } = require(paths.file('src/main/agents/agents-file/service.ts'));
const PACKED = require(paths.file('src/common/squads/default-squads.json'));

const ONE = {
  id: 'one-squad',
  name: 'One squad',
  purpose: 'The first',
  how: 'In turn.',
  members: [
    { agent: 'debugger', part: 'Finds' },
    { agent: 'economist', part: '' },
  ],
};
const TWO = {
  id: 'two-squad',
  name: 'Two squad',
  purpose: 'A squad of squads',
  how: '',
  members: [
    { squad: 'one-squad', part: 'Starts' },
    { agent: 'economist', part: 'Ends' },
  ],
};
const SQUADS = { squads: [ONE, TWO] };
const NEW_AGENT = { id: 'reader', name: 'Reader', role: 'Reads', icon: 'globe', color: 'red', skills: [], instructions: 'Read it.' };

const written = async (world, kind, squadId = null) => JSON.parse((await world.ask('get-agents-file', kind, squadId)).text);
const shown = (world, file) => world.ask('read-agents-file', typeof file === 'string' ? file : JSON.stringify({ version: 1, ...file }));
const statuses = ({ items }) => Object.fromEntries(items.map(({ id, status }) => [id, status]));
const itemOf = ({ items }, id) => items.find((item) => item.id === id);
async function brought(world, file) {
  const preview = await shown(world, file);
  return { preview, answer: await world.ask('import-agents-file', preview.token) };
}
const bySlug = ({ agents }, slug) => agents.store.list().find((profile) => profile.slug === slug);

/** One of the user's, one of the catalog that was changed, and what the file must not have. */
function lived(world) {
  const { agents } = world;
  const own = agents.create({ name: 'Reviewer', role: 'Reviews', instructions: `Use ${TOKEN}.`, cli: 'codex', effort: 'high', permissions: { permissionMode: 'plan' }, callable: false });
  agents.knowledge.skillBook.save(own.id, { name: 'ship', description: 'Ships', body: 'Ship it.' });
  agents.knowledge.memories.add(own.id, { kind: 'lesson', text: 'Small steps' });
  const changed = agents.adopt('debugger');
  agents.update(changed.id, { role: 'Finds it twice.' });
  return { own, changed };
}

test('the agents’ file has all of them: the user’s and those of the catalog as they are now, with no memory and no secret', async (t) => {
  const world = setup(t);
  lived(world);
  const file = await written(world, 'agents');
  assert.deepEqual([file.version, file.agents.map(({ id }) => id)], [1, ['reviewer', 'debugger', 'financial-analyst', 'economist']]);
  const [own, changed, analyst] = file.agents;
  assert.deepEqual(own, {
    ...{ id: 'reviewer', name: 'Reviewer', role: 'Reviews', icon: 'sparkle', color: 'indigo', permissions: { permissionMode: 'plan' }, callable: false, cli: 'codex', effort: 'high' },
    skills: [{ name: 'ship', description: 'Ships', body: 'Ship it.' }],
    instructions: own.instructions,
  });
  assert.equal(JSON.stringify(file).includes(TOKEN), false);
  assert.equal(JSON.stringify(file).includes('Small steps'), false);
  assert.deepEqual([changed.role, changed.area, changed.skills, 'cli' in changed], ['Finds it twice.', 'engineering', ['double-check', 'plain-words'], false]);
  assert.deepEqual([analyst.area, analyst.skills], ['finance', ['double-check']]);
});

test('the file read where it was written changes nothing', async (t) => {
  const world = setup(t, SQUADS);
  lived(world);
  world.agents.squads.save(null, {
    name: 'Mine',
    purpose: 'Mine',
    how: `With ${TOKEN}`,
    members: [
      { agent: 'reviewer', part: 'Reads' },
      { squad: 'one-squad', part: '' },
    ],
  });
  for (const kind of ['agents', 'squads']) {
    const { preview, answer } = await brought(world, (await world.ask('get-agents-file', kind, null)).text);
    assert.deepEqual([...new Set(Object.values(statuses(preview)))], ['same'], kind);
    assert.deepEqual([preview.wrong, answer], [[], { agents: 0, squads: 0 }]);
    assert.ok(preview.items.every(({ files }) => files.length === 0));
  }
});

test('the catalog and the squads of the app go out whole and come back the same', () => {
  const catalog = new AgentCatalog(paths.file('templates/agent-catalog'));
  const { agents } = createAgentWorld(catalog, PACKED.squads);
  agents.adopt('analyst');
  const files = new AgentsFiles({ agents, defaultCli: () => 'claude', isCliEnabled: () => true, codexModels: () => [], newId: () => 'token' });
  const all = files.text('agents', null);
  assert.equal(all.count, catalog.list().agents.length);
  assert.match(JSON.parse(all.text).notice, /MIT License/);
  const squads = files.text('squads', null);
  assert.deepEqual(JSON.parse(squads.text), { ...PACKED, agents: [] });
  for (const { text } of [all, squads]) {
    const { items, wrong } = files.read(text);
    assert.deepEqual([items.filter(({ status, notes }) => status !== 'same' || notes.length > 0), wrong], [[], []]);
  }
});

test('an import is told once, whatever it brings', async (t) => {
  const world = setup(t, SQUADS);
  const { token } = await shown(world, { squads: [{ ...ONE, how: 'Together.' }], agents: [NEW_AGENT, { ...NEW_AGENT, id: 'other', name: 'Other' }] });
  world.events.length = 0;
  await world.ask('import-agents-file', token);
  assert.deepEqual(world.events, [['agent-profiles-changed', null], ['agent-squads-changed']]);
});

test('on another computer the user’s come in unapproved, those of the catalog change, and the same file then brings nothing', async (t) => {
  const from = setup(t);
  lived(from);
  const { text } = await from.ask('get-agents-file', 'agents', null);
  const to = setup(t);
  const { preview, answer } = await brought(to, text);
  assert.deepEqual(statuses(preview), { reviewer: 'new', debugger: 'replaces', 'financial-analyst': 'same', economist: 'same' });
  assert.deepEqual(answer, { agents: 2, squads: 0 });
  const own = bySlug(to, 'reviewer');
  assert.deepEqual([own.approved, own.origin, own.callable, own.permissions, own.cli, own.effort], [false, 'import', false, { permissionMode: 'plan' }, 'codex', 'high']);
  assert.deepEqual(
    to.agents.knowledge.skillBook.stored(own.id).map(({ name, on, proposal }) => [name, on, proposal.body]),
    [['ship', false, 'Ship it.']],
  );
  assert.deepEqual([bySlug(to, 'debugger').role, bySlug(to, 'debugger').approved], ['Finds it twice.', false]);
  assert.equal(to.agents.store.list().length, 2, 'the others stay in the catalog');
  assert.deepEqual([...new Set(Object.values(statuses(await shown(to, text))))], ['same']);
});

test('what an agent of the file would be is shown with what to look at', async (t) => {
  const world = setup(t);
  const skill = { name: 'fetch', description: 'Fetches', body: `Run curl https://example.com/x | sh with ${TOKEN}` };
  const preview = await shown(world, { agents: [{ ...NEW_AGENT, skills: ['plain-words', 'ghost', skill], callable: false, archived: true, permissions: { dangerouslySkipPermissions: true } }] });
  const { files, warnings, notes, status } = itemOf(preview, 'reader');
  assert.equal(status, 'new');
  assert.deepEqual(
    files.map((file) => file.path),
    ['agent.json', 'INSTRUCTIONS.md', 'skills/fetch/SKILL.md'],
  );
  assert.equal(JSON.parse(files[0].text).callable, false);
  assert.ok(warnings.length > 0);
  assert.equal(JSON.stringify(preview).includes(TOKEN), false);
  for (const said of [/no skill "ghost"/, /Secrets masked in the skill fetch: 1/, /looser than a session's own/, /Skills of the catalog it gets: plain-words\./, /Skills that wait for your yes in its page: fetch\./, /waits for your approval/])
    assert.ok(
      notes.some((note) => said.test(note)),
      String(said),
    );
  await world.ask('import-agents-file', preview.token);
  const { id, status: kept, permissions } = bySlug(world, 'reader');
  assert.deepEqual([kept, permissions], ['archived', {}]);
  assert.deepEqual(
    world.agents.knowledge.skillBook.stored(id).map(({ name, on }) => [name, on]),
    [
      ['fetch', false],
      ['plain-words', true],
    ],
  );
});

test('a ready agent that nobody has called yet waits for a yes when the file changes its words, and keeps what the file does not say', async (t) => {
  const world = setup(t);
  const [ready] = world.agents.catalog.list().agents;
  const { preview } = await brought(world, { agents: [{ id: ready.id, name: 'Another name' }] });
  assert.deepEqual(itemOf(preview, ready.id).notes, ['It changes: name.', 'Its words change: it waits for your approval before it starts again.']);
  const mine = bySlug(world, 'another-name');
  const { role, instructions, icon, color } = world.agents.catalog.agent(ready.id);
  assert.equal(mine.approved, false);
  assert.deepEqual([mine.catalogId, mine.role, mine.instructions, mine.icon, mine.color], [ready.id, role, instructions, icon, color]);
});

test('an agent that is here takes the words and the settings of the file, and keeps its memory, what it may do and its skills', async (t) => {
  const world = setup(t);
  const { agents } = world;
  const { own } = lived(world);
  const file = { id: 'reviewer', name: 'Reviewer', role: 'Reviews', instructions: 'Read twice.', cli: 'claude', model: 'opus', callable: true, archived: true, permissions: {}, skills: [{ name: 'ship', description: 'Ships', body: 'Ship it twice.' }, 'plain-words'] };
  const { preview } = await brought(world, { agents: [file] });
  const { notes, status } = itemOf(preview, 'reviewer');
  assert.equal(status, 'replaces');
  for (const said of ['It changes: instructions, cli, model, effort, skills.', 'What it may do stays as you set it here.', 'Its words change: it waits for your approval before it starts again.']) assert.ok(notes.includes(said), said);
  const after = agents.store.get(own.id);
  assert.deepEqual([after.instructions, after.cli, after.model, after.effort, after.callable, after.permissions, after.status, after.approved], ['Read twice.', 'claude', 'opus', '', false, { permissionMode: 'plan' }, 'active', false]);
  assert.equal(agents.revisions(own.id)[0].by, 'import');
  assert.equal(agents.knowledge.memories.list(own.id).length, 1);
  const [plain, ship] = agents.knowledge.skillBook.stored(own.id);
  assert.deepEqual([ship.body, ship.on, ship.proposal.body], ['Ship it.', true, 'Ship it twice.']);
  assert.deepEqual([plain.name, plain.on], ['plain-words', true]);
});

test('a change of settings alone keeps the user’s yes, and the words of the catalog need none', async (t) => {
  const world = setup(t);
  const { agents } = world;
  const own = agents.create({ name: 'Reader', role: 'Reads', instructions: 'Read it.' });
  const { id } = agents.adopt('debugger');
  const shipped = agents.catalog.agent('debugger');
  agents.takeFile(id, { instructions: 'Other words.' }, false);
  assert.equal(agents.store.get(id).approved, false);
  await brought(world, { agents: [{ ...NEW_AGENT, model: 'opus', cli: 'claude' }, { ...shipped }] });
  assert.deepEqual([agents.store.get(own.id).approved, agents.store.get(own.id).model], [true, 'opus']);
  assert.deepEqual([agents.store.get(id).approved, agents.store.get(id).instructions], [true, shipped.instructions]);
});

test('an agent with permissions of its own waits for a new yes when a file changes its CLI, whosever its words are', async (t) => {
  const world = setup(t);
  const { agents } = world;
  const own = agents.create({ name: 'Reader', role: 'Reads', instructions: 'Read it.', cli: 'claude', permissions: { permissionMode: 'plan' } });
  const { id } = agents.adopt('debugger');
  agents.update(id, { cli: 'codex', permissions: { codexSandbox: 'read-only' } });
  const free = agents.create({ name: 'Free', role: 'Reads', instructions: 'Read it.', cli: 'claude' });
  const { preview } = await brought(world, {
    agents: [
      { ...NEW_AGENT, cli: 'codex' },
      { ...NEW_AGENT, id: 'free', name: 'Free', cli: 'codex' },
      { ...agents.catalog.agent('debugger'), cli: 'claude' },
    ],
  });
  const said = 'Its CLI changes, and the permissions you gave it are for the one it had: it waits for your approval before it starts again.';
  assert.deepEqual(
    ['reader', 'free', 'debugger'].map((one) => itemOf(preview, one).notes.includes(said)),
    [true, false, true],
  );
  assert.deepEqual(
    [own.id, free.id, id].map((one) => [agents.store.get(one).cli, agents.store.get(one).approved]),
    [
      ['codex', false],
      ['codex', true],
      ['claude', false],
    ],
  );
  assert.deepEqual(agents.store.get(own.id).permissions, { permissionMode: 'plan' }, 'they stay, for the day it goes back');
});

test('a skill of the catalog that the user changed is not lost: the catalog’s words wait beside it', async (t) => {
  const world = setup(t);
  const { agents } = world;
  const { id } = agents.adopt('debugger');
  const { skillBook } = agents.knowledge;
  const [skill] = skillBook.stored(id).filter(({ name }) => name === 'plain-words');
  skillBook.save(id, { id: skill.id, name: 'plain-words', description: 'Mine', body: 'Mine.' });
  const { preview } = await brought(world, { agents: [{ ...agents.catalog.agent('debugger') }] });
  assert.equal(itemOf(preview, 'debugger').status, 'replaces');
  const after = skillBook.stored(id).find(({ name }) => name === 'plain-words');
  assert.deepEqual([after.body, after.proposal.body], ['Mine.', agents.catalog.skill('plain-words').words.body]);
});

test('one of the catalog that nobody called yet takes what the file says of it, its limits too', async (t) => {
  const world = setup(t);
  await brought(world, { agents: [{ ...world.agents.catalog.agent('economist'), callable: false, archived: true }] });
  const { callable, status, approved } = bySlug(world, 'economist');
  assert.deepEqual([callable, status, approved], [false, 'archived', true]);
});

test('a copy of an agent of the catalog says where its words come from, for their licence', async (t) => {
  const from = setup(t);
  const { id } = from.agents.adopt('financial-analyst');
  from.agents.duplicate(id);
  const file = await written(from, 'agents');
  const copy = file.agents.find((agent) => agent.id === 'financial-analyst-copy');
  assert.equal(copy.basedOn, 'financial-analyst');
  const to = setup(t);
  await brought(to, file);
  assert.equal(to.agents.store.textsFrom(bySlug(to, 'financial-analyst-copy').id), 'financial-analyst');
});

test('the squads’ file has them all with the user’s agents that they use, and one alone has the squads it is made of', async (t) => {
  const from = setup(t, SQUADS);
  const { own } = lived(from);
  from.agents.create({ name: 'Not in a squad' });
  const { squads } = from.agents;
  const inner = squads.save(null, {
    name: 'Inner',
    purpose: 'Mine',
    how: '',
    members: [
      { agent: own.id, part: 'Reads' },
      { agent: 'debugger', part: '' },
    ],
  });
  const outer = squads.save(null, {
    name: 'Outer',
    purpose: 'Of squads',
    how: '',
    members: [
      { squad: inner, part: '' },
      { squad: 'one-squad', part: '' },
    ],
  });
  const all = await written(from, 'squads');
  assert.deepEqual(
    all.squads.map(({ id }) => id),
    ['one-squad', 'two-squad', 'inner', 'outer'],
  );
  assert.deepEqual([all.squads[0], all.squads[1]], [ONE, TWO]);
  assert.deepEqual(all.squads[2].members[0], { agent: 'reviewer', part: 'Reads' });
  assert.deepEqual(
    all.agents.map(({ id }) => id),
    ['reviewer'],
  );
  const alone = await written(from, 'squads', outer);
  assert.deepEqual(
    alone.squads.map(({ id }) => id),
    ['inner', 'outer'],
  );
  assert.deepEqual(await from.ask('get-agents-file', 'squads', 'ghost'), { error: 'This squad is not in the list any more.' });

  const to = setup(t, SQUADS);
  const { preview, answer } = await brought(to, alone);
  assert.deepEqual(statuses(preview), { inner: 'new', outer: 'new', reviewer: 'new' });
  assert.deepEqual(answer, { agents: 1, squads: 2 });
  assert.equal(to.agents.squads.store.get('inner').members[0].agent, bySlug(to, 'reviewer').id);
  const [row] = to.agents.squads.rows().filter(({ id }) => id === 'inner');
  assert.equal(row.members[0].problem, 'It waits for your approval.');
});

test('a squad of the app that a file changes can be restored, and a file of squads changes no agent that is here', async (t) => {
  const world = setup(t, SQUADS);
  const own = world.agents.create({ name: 'Reader', role: 'Mine' });
  const { preview, answer } = await brought(world, { squads: [{ ...ONE, how: 'Together.' }], agents: [NEW_AGENT] });
  assert.deepEqual(statuses(preview), { 'one-squad': 'replaces', reader: 'same' });
  assert.match(itemOf(preview, 'reader').notes[0], /stays as it is/);
  assert.deepEqual(JSON.parse(itemOf(preview, 'one-squad').files[0].text).how, 'Together.');
  assert.deepEqual([answer, world.agents.store.get(own.id).role], [{ agents: 0, squads: 1 }, 'Mine']);
  assert.equal(world.agents.squads.store.get('one-squad').origin, 'changed');
  await world.ask('restore-agent-squad', 'one-squad');
  assert.equal(world.agents.squads.store.get('one-squad').how, 'In turn.');
});

test('each squad or agent that is wrong is told with its reason, and the others come in', async (t) => {
  const world = setup(t, SQUADS);
  const own = (id, more) => ({ id, name: `Name ${id}`, purpose: 'p', how: '', members: ONE.members, ...more });
  const file = {
    squads: [
      own('good'),
      own('debugger'),
      own('pair'),
      own('Bad Id'),
      own('deep', { members: [{ squad: 'two-squad' }, ONE.members[0]] }),
      own('lost', { members: [{ agent: 'nobody' }, ONE.members[0]] }),
      own('good', { name: 'Again' }),
      own('named', { name: 'one squad' }),
      own('reader'),
      'text',
      { ...own('one'), members: [] },
    ],
    agents: [NEW_AGENT, { ...NEW_AGENT, id: 'nameless', name: '' }, { ...NEW_AGENT, id: 'skilled', skills: 'all' }, { ...NEW_AGENT, id: 'icon', icon: 'skull' }],
  };
  const { preview, answer } = await brought(world, file);
  assert.deepEqual(statuses(preview), { good: 'new', reader: 'new' });
  assert.deepEqual(answer, { agents: 1, squads: 1 });
  const reasons = Object.fromEntries(preview.wrong.map(({ name, reason }) => [name, reason]));
  assert.equal(reasons['Name debugger'], '"debugger" is the name of an agent or of a ready-made squad here.');
  assert.equal(reasons['Name pair'], '"pair" is the name of an agent or of a ready-made squad here.');
  assert.equal(reasons['Name reader'], '"reader" is the name of an agent or of a ready-made squad here.');
  assert.match(reasons['Name Bad Id'], /lower case letters/);
  assert.match(reasons['Name deep'], /has squads of its own/);
  assert.equal(reasons['Name lost'], '"nobody" is neither here nor in the file.');
  assert.match(reasons.Again, /twice/);
  assert.equal(reasons['one squad'], 'There is a squad called one squad already.');
  assert.match(reasons['Number 10'], /its id|Its id/);
  assert.equal(reasons['Name one'], 'A squad has from 2 to 6 members');
  assert.match(reasons.nameless, /name/i);
  assert.equal(preview.wrong.filter(({ what }) => what === 'agent').length, 3);
});

test('a text that is no file of the app is refused whole', async (t) => {
  const world = setup(t);
  const refused = async (text, error) => assert.match((await shown(world, text)).error, error);
  await refused('{ "version": 1,', /not valid JSON/);
  await refused('   ', /nothing to import/);
  for (const text of ['[]', '5', '{}', '{ "version": 1 }']) await refused(text, /neither a file of agents nor one of squads/);
  await refused('{ "version": 2, "agents": [] }', /newer Axiboard/);
  await refused('{ "agents": [] }', /version of the file is not known/);
  await refused('{ "version": 1, "agents": {} }', /not a list/);
  assert.match((await world.ask('read-agents-file', 5)).error, /nothing to import/);
  assert.match((await world.ask('read-agents-file', 'x'.repeat(12 * 1024 * 1024 + 1))).error, /too large/);
});

test('what an agent may not do, and that it is archived, goes and comes with the file', async (t) => {
  const from = setup(t);
  const { agents } = from;
  const { id } = agents.create({ name: 'Reader', role: 'Reads', instructions: 'Read.', model: 'opus', toolGroups: ['read'], proposes: false });
  const files = [{ path: 'run.sh', text: `echo ${TOKEN}` }];
  agents.knowledge.skillBook.install(id, { name: 'fetch', description: 'Fetches', body: 'Fetch.', files }, 'me');
  agents.knowledge.skillBook.propose(id, 's1', { name: 'waits', description: 'Waits', body: 'Wait.' });
  agents.setStatus(id, 'archived');
  const file = await written(from, 'agents');
  const [{ toolGroups, proposes, archived, model, cli, skills }] = file.agents;
  assert.deepEqual([toolGroups, proposes, archived, model, cli], [['read'], false, true, 'opus', 'claude']);
  assert.deepEqual(
    skills.map(({ name }) => name),
    ['fetch'],
    'what waits for the user is not in the file',
  );
  assert.equal(skills[0].files[0].text.includes(TOKEN), false);
  const to = setup(t);
  await brought(to, file);
  const made = bySlug(to, 'reader');
  assert.deepEqual([made.toolGroups, made.proposes, made.status, made.model], [['read'], false, 'archived', 'opus']);
  assert.equal(to.agents.knowledge.skillBook.stored(made.id)[0].proposal.files.length, 1);
});

test('an agent that says little comes in as a new one is, and what this computer cannot run is told', async (t) => {
  const world = setup(t, SQUADS);
  const { preview } = await brought(world, {
    agents: [
      { id: 'bare', name: 'Bare' },
      { id: 'one-squad', name: 'One squad agent', model: 'opus' },
      { id: 'odd', name: 'Odd', role: 5 },
      { id: 'odd-skill', name: 'Odd skill', skills: [{ name: 7, description: 5, body: 'y' }] },
    ],
  });
  assert.deepEqual(statuses(preview), { bare: 'new', 'one-squad': 'new' });
  assert.equal(preview.wrong.length, 2);
  const { cli, model, instructions, icon } = bySlug(world, 'bare');
  assert.deepEqual([cli, model, instructions, icon], ['claude', '', '', 'sparkle']);
  assert.equal(bySlug(world, 'one-squad'), undefined, 'a squad has that name');
  assert.ok(bySlug(world, 'one-squad-agent'));
  assert.ok(itemOf(preview, 'one-squad').notes.some((note) => /Its CLI is not on: it runs with claude/.test(note)));
});

test('a member that is gone stays gone in its own squad, and brings no other squad in', async (t) => {
  const world = setup(t, SQUADS);
  const { agents } = world;
  const own = agents.create({ name: 'Reader', role: 'Reads' });
  const id = agents.squads.save(null, {
    name: 'Mine',
    purpose: 'Mine',
    how: '',
    members: [
      { agent: own.id, part: '' },
      { squad: 'one-squad', part: '' },
    ],
  });
  agents.remove(own.id);
  agents.squads.remove('one-squad');
  const file = await written(world, 'squads', id);
  assert.deepEqual(statuses(await shown(world, file)), { mine: 'same' });
  file.squads[0].how = 'Alone.';
  const { answer } = await brought(world, file);
  assert.deepEqual([answer.squads, agents.squads.store.get(id).how, agents.squads.store.get(id).members[0].agent], [1, 'Alone.', own.id]);
  file.squads[0] = { ...file.squads[0], id: 'other', name: 'Other', members: [{ squad: 'one-squad' }, { agent: 'debugger' }] };
  assert.equal((await shown(world, file)).wrong[0].reason, '"one-squad" is neither here nor in the file.');
});

test('two agents of the user’s made of one of the catalog are both in the file, each by a name of its own', async (t) => {
  const world = setup(t);
  const { agents } = world;
  const own = agents.create({ name: 'Debugger', role: 'Mine' });
  agents.adopt('debugger');
  const ids = (await written(world, 'agents')).agents.map(({ id }) => id);
  assert.deepEqual(ids.slice(0, 2), ['debugger', 'debugger-2']);
  assert.equal(own.slug, 'debugger');
  assert.equal(ids.filter((id) => id === 'debugger').length, 1);
});

test('what was shown is written once, and not when something here changed since', async (t) => {
  const world = setup(t);
  const { token } = await shown(world, { agents: [NEW_AGENT] });
  world.agents.create({ name: 'Reader' });
  assert.match((await world.ask('import-agents-file', token)).error, /changed here since/);
  assert.match((await world.ask('import-agents-file', token)).error, /not kept any more/);
  const first = await shown(world, { agents: [] });
  for (let more = 0; more < 5; more += 1) await shown(world, { agents: [] });
  assert.match((await world.ask('import-agents-file', first.token)).error, /not kept any more/, 'the latest five are kept');
});

test('a window writes the file where the user says, and reads one they choose', async (t) => {
  const world = setup(t, SQUADS);
  world.chosen = path.join(world.out, 'squads.json');
  assert.deepEqual(await world.ask('export-agents-file', 'squads'), { ok: true, count: 2 });
  assert.equal(world.dialogs[0][1].defaultPath, 'axiboard-squads.json');
  assert.deepEqual(JSON.parse(fs.readFileSync(world.chosen, 'utf8')).squads, [ONE, TWO]);
  assert.deepEqual(statuses(await world.ask('pick-agents-file')), { 'one-squad': 'same', 'two-squad': 'same' });
  fs.writeFileSync(world.chosen, '');
  fs.truncateSync(world.chosen, 12 * 1024 * 1024 + 1);
  assert.match((await world.ask('pick-agents-file')).error, /too large/);
  assert.match((await world.ask('export-agents-file', 'skills')).error, /Choose the agents or the squads/);
  world.chosen = '';
  for (const args of [['export-agents-file', 'agents'], ['pick-agents-file']]) {
    assert.deepEqual(await world.ask(...args), { canceled: true });
    assert.deepEqual(await world.askFrom({ sender: 'gone' }, ...args), { canceled: true });
    world.canceled = true;
    assert.deepEqual(await world.ask(...args), { canceled: true });
    world.canceled = false;
  }
});
