// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What an agent and a squad are in the files of a repository (src/main/agents/repository): only what is in a closed list,
// nothing of this computer, and the same again when they are read on another one.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const paths = require('../testing/paths');
const { TOKEN } = require('./helpers/agent-package-world');
const { KEY, TEAM, at, computer, files, itemOf, listed, looked, previewed, pulled, put, reviewer, states, taken, text, written } = require('./helpers/repository-agents-world');

const { FIELDS } = require(paths.file('src/main/agents/repository/layout.ts'));
const { putTeam } = require(paths.file('src/main/agents/repository/disk.ts'));

const shared = Object.keys(FIELDS).filter((key) => FIELDS[key] === 'shared');
const squadOf = (...members) => ({ name: 'Review squad', purpose: 'Reads it twice', how: 'One after\nthe other.', members });

test('the files have the fields of a closed list and no other', async (t) => {
  const world = computer(t);
  const { id } = reviewer(world, { permissions: { permissionMode: 'plan', dangerouslySkipPermissions: false }, toolGroups: ['plan', 'read'], callable: false, proposes: false, model: 'gpt-x' });
  world.agents.store.keepTextsFrom(id, 'financial-analyst');
  const squad = world.agents.squads.save(null, squadOf({ agent: id, part: 'Reads' }, { agent: 'debugger', part: '' }));
  await written(world, 'squad', squad);
  const settings = JSON.parse(text(world, 'agents/reviewer/agent.json'));
  assert.deepEqual(Object.keys(settings), ['format', 'version', 'name', 'role', 'icon', 'color', 'cli', 'model', 'effort', 'permissions', 'toolGroups', 'callable', 'proposes', 'textsFrom', 'skills']);
  assert.deepEqual(shared.toSorted(), [...Object.keys(settings).filter((key) => !['format', 'version', 'textsFrom', 'skills'].includes(key)), 'instructions'].toSorted());
  assert.deepEqual([settings.permissions, settings.toolGroups, settings.skills, settings.textsFrom], [{ permissionMode: 'plan', dangerouslySkipPermissions: false }, ['read', 'plan'], ['plain-words'], 'financial-analyst']);
  assert.deepEqual(JSON.parse(text(world, 'squads/review-squad.json')), {
    version: 1,
    ...squadOf({ agent: 'reviewer', part: 'Reads' }, { agent: 'debugger', part: '' }),
  });
  assert.deepEqual(files(world), ['agents/reviewer/agent.json', 'agents/reviewer/INSTRUCTIONS.md', 'agents/reviewer/NOTICE.txt', 'agents/reviewer/skills/ship/run/go.sh', 'agents/reviewer/skills/ship/SKILL.md', 'squads/review-squad.json']);
  assert.equal(text(world, 'agents/reviewer/INSTRUCTIONS.md'), 'Read the change.\n\nThen say what is wrong.\n');
  for (const [what, localId] of [
    ['agent', id],
    ['squad', squad],
  ]) {
    const { files: again, removed } = await previewed(world, what, localId);
    assert.deepEqual([again, removed], [[], []], `${what}: what is written once is not written twice`);
  }
  world.agents.store.keepTextsFrom(id, null);
  const { files: changed, removed } = await previewed(world, 'agent', id);
  assert.deepEqual([changed.map((file) => file.path), removed], [[`${TEAM}/agents/reviewer/agent.json`], []], 'the notice of a licence is never taken away');
});

test('nothing of the computer is in the files: memory, account, sessions, trials, actions, ids, approval, what waits', async (t) => {
  const world = computer(t);
  const { agents, database } = world;
  const { id } = reviewer(world, { claudeConfigDir: 'SENTINEL-account', permissions: { permissionMode: 'acceptEdits' } });
  const { actions, memories, skillBook } = agents.knowledge;
  memories.add(id, { kind: 'lesson', text: 'SENTINEL-memory' });
  actions.save(id, { name: 'SENTINEL-action', prompt: 'SENTINEL-prompt', opens: 'ask', shortcut: 'Ctrl+Alt+KeyK' });
  skillBook.propose(id, 's1', { name: 'guess', description: 'SENTINEL-waits', body: 'SENTINEL-waits' });
  skillBook.propose(id, 's1', { name: 'ship', description: 'Ships', body: 'SENTINEL-change' });
  agents.store.links.linkSession({ sessionId: 'SENTINEL-session', profileId: id, profileName: 'Reviewer', revision: 1, how: 'started', fromSessionId: null, projectId: 'p1', choices: null, toolLimit: null, startedAt: '2026-01-02T03:04:05.000Z' });
  database.prepare("INSERT INTO agent_trial_cases (id, profileId, projectId, createdAt, data) VALUES ('SENTINEL-case', ?, 'p1', 'c', '{}')").run(id);
  const { preview } = await written(world, 'agent', id);
  const all = files(world)
    .map((file) => `${file}\n${text(world, file)}`)
    .join('\n');
  assert.equal(all.includes('SENTINEL'), false, all);
  for (const kept of [id, 'acceptEdits', 'approved', 'catalogId', 'createdAt', 'KeyK']) assert.equal(all.includes(kept), false, kept);
  assert.deepEqual(preview.notes, ['Reviewer: only the strictest permissions are shared. These stay here: permissionMode.', 'Reviewer: what waits for your approval in its skills is not shared: 2.']);
});

const KEY_BLOCK = `-----BEGIN PRIVATE KEY-----\n${'QUJD'.repeat(30)}\n-----END PRIVATE KEY-----`;
const STOPPERS = (world) => [
  [TOKEN, 'secret or private key'],
  [KEY_BLOCK, 'secret or private key'],
  [`${world.project}/notes`, 'folder path'],
  [`${world.home}/notes`, 'folder path'],
  ['/Users/jo/notes', 'home folder path'],
  ['lantern.tail1234.ts.net', 'tailnet address'],
  ['100.101.102.103', 'tailnet address'],
  ['<<<<<<< ours\na\n>>>>>>> theirs', 'marks of a conflict of git'],
];

test('an agent with more than is read of one from a repository is not written, and what is over is told', async (t) => {
  const world = computer(t);
  const { id } = reviewer(world);
  const { skillBook } = world.agents.knowledge;
  const files = Array.from({ length: 5 }, (_, index) => ({ path: `lines-${index}.txt`, text: 'y\n'.repeat(20_001) }));
  skillBook.install(id, { name: 'long', description: 'Long', body: 'Read.', files }, 'me');
  const { token, stops } = await previewed(world, 'agent', id);
  const folder = `${TEAM}/agents/reviewer`;
  assert.equal(token, null);
  assert.deepEqual(
    stops.map(({ file, what }) => [file, what]),
    [...files.map((file) => [`${folder}/skills/long/${file.path}`, 'more than 20000 lines']), [folder, 'more than 100000 lines in all its files']],
  );
});

test('an agent with more bytes or files than is read of one from a repository is not written either', async (t) => {
  const world = computer(t);
  const { id } = reviewer(world);
  const { skillBook } = world.agents.knowledge;
  const large = 'y'.repeat(250_000);
  const files = Array.from({ length: 60 }, (_, index) => ({ path: `f-${index}.txt`, text: index < 3 ? large : 'y' }));
  for (let at = 0; at < 9; at += 1) skillBook.install(id, { name: `many-${at}`, description: 'Many', body: 'Read.', files }, 'me');
  const { token, stops } = await previewed(world, 'agent', id);
  const folder = `${TEAM}/agents/reviewer`;
  assert.equal(token, null);
  assert.deepEqual(
    stops.map(({ file, what }) => [file, what]),
    [
      [folder, 'more than 5 MB'],
      [folder, 'more than 500 files'],
    ],
  );
});

test('a secret, a folder of the computer or an address of the tailnet stops the write, in any text and in a script', async (t) => {
  const world = computer(t);
  const { agents } = world;
  const { id } = reviewer(world);
  const { skillBook } = agents.knowledge;
  const places = [
    ['INSTRUCTIONS.md', (said) => agents.update(id, { instructions: `Use ${'\n'}${said}` }), () => agents.update(id, { instructions: 'Read.' })],
    ['skills/extra/SKILL.md', (said) => skillBook.install(id, { name: 'extra', description: 'Extra', body: `\n${said}` }, 'me'), (made) => skillBook.remove(made.id)],
    ['skills/extra/run.sh', (said) => skillBook.install(id, { name: 'extra', description: 'Extra', body: 'Run.', files: [{ path: 'run.sh', text: `echo\n${said}\n` }] }, 'me'), (made) => skillBook.remove(made.id)],
  ];
  for (const [said, what] of STOPPERS(world)) {
    for (const [file, dirty, clean] of places) {
      const made = dirty(said);
      const { token, stops } = await previewed(world, 'agent', id);
      assert.equal(token, null, `${what} in ${file}`);
      assert.ok(
        stops.some((one) => one.what === what && one.file === `${TEAM}/agents/reviewer/${file}` && one.count === 1),
        `${what} in ${file}: ${JSON.stringify(stops)}`,
      );
      clean(made);
    }
  }
  for (const [key, value] of [
    ['name', `Re ${TOKEN}`.slice(0, 60)],
    ['role', '/Users/jo/notes'],
    ['model', 'lantern.tail1234.ts.net'],
  ]) {
    const before = agents.store.get(id);
    agents.update(id, { [key]: value });
    assert.equal((await previewed(world, 'agent', id)).token, null, key);
    agents.update(id, { [key]: before[key] });
  }
  assert.deepEqual(files(world), [], 'no file was written, whole or not');
  assert.ok((await previewed(world, 'agent', id)).token);
});

test('the texts of a squad are looked at as those of an agent, and one of them stops the whole write', async (t) => {
  const world = computer(t);
  const { id } = reviewer(world);
  for (const fields of [
    { name: 'In /Users/jo' },
    { purpose: 'For 100.101.102.103' },
    { how: `With ${TOKEN}` },
    {
      members: [
        { agent: id, part: 'In /Users/jo/x' },
        { agent: 'debugger', part: '' },
      ],
    },
  ]) {
    const squad = world.agents.squads.save(null, { ...squadOf({ agent: id, part: '' }, { agent: 'debugger', part: '' }), ...fields });
    const { token, stops } = await previewed(world, 'squad', squad);
    assert.deepEqual([token, stops.length], [null, 1], JSON.stringify(fields));
    world.agents.squads.remove(squad);
  }
  assert.deepEqual(files(world), []);
});

test('a program that reads a token is no secret, an email address and an id are only told, and the words of the catalog are not looked at', async (t) => {
  const world = computer(t);
  const { agents } = world;
  const { id } = reviewer(world, { instructions: 'Clone git@example.com:shop.git, as 123e4567-e89b-42d3-a456-426614174000 does. Then git@example.com again.' });
  agents.knowledge.skillBook.install(id, { name: 'login', description: 'Logs in', body: 'token = readToken()' }, 'me');
  const { token, stops, warnings } = await previewed(world, 'agent', id);
  assert.ok(token);
  const file = `${TEAM}/agents/reviewer/INSTRUCTIONS.md`;
  assert.deepEqual(
    [stops, warnings],
    [
      [],
      [
        { file, what: 'email address', count: 2 },
        { file, what: 'id', count: 1 },
      ],
    ],
  );
  agents.update(id, { role: 'Ask jo@example.org', model: 'al@example.org' });
  assert.deepEqual((await previewed(world, 'agent', id)).warnings[0], { file: `${TEAM}/agents/reviewer/agent.json`, what: 'email address', count: 2 }, 'each thing is told once for a file');
  const { instructions } = agents.catalog.agent('financial-analyst');
  const copy = agents.duplicate(agents.adopt('financial-analyst').id);
  agents.catalog.agent = () => ({ name: 'n', role: 'r', instructions: `${instructions} /Users/jo` });
  agents.update(copy.id, { instructions: `${instructions} /Users/jo` });
  assert.deepEqual((await previewed(world, 'agent', copy.id)).stops, []);
});

test('an agent and a squad are the same on another computer, and the list says so on both', async (t) => {
  const from = computer(t);
  const { id } = reviewer(from);
  const squad = from.agents.squads.save(null, squadOf({ agent: id, part: 'Reads' }, { agent: 'debugger', part: 'Finds' }));
  await written(from, 'squad', squad);
  assert.deepEqual(await states(from), { reviewer: 'same', 'review-squad': 'same' });
  const to = computer(t);
  pulled(from, to);
  assert.deepEqual(await states(to), { reviewer: 'new', 'review-squad': 'new' });
  const { answer } = await taken(to, 'squad', 'review-squad');
  assert.deepEqual(answer, { id: 'review-squad', agents: 1, squads: 1 });
  const [there] = to.agents.store.list();
  const words = ({ name, role, instructions, cli, model, effort, icon, color }) => ({ name, role, instructions, cli, model, effort, icon, color });
  assert.deepEqual(words(there), words(from.agents.store.get(id)));
  assert.deepEqual(to.agents.squads.store.get('review-squad').members, [
    { agent: there.id, part: 'Reads' },
    { agent: 'debugger', part: 'Finds' },
  ]);
  const skills = to.agents.knowledge.skillBook.stored(there.id);
  assert.deepEqual(
    skills.map(({ name, on, proposal }) => [name, on, proposal?.body, proposal?.files]),
    [
      ['plain-words', true, undefined, undefined],
      ['ship', false, 'Ship it.', [{ path: 'run/go.sh', text: '#!/bin/sh\necho ok\n' }]],
    ],
  );
  assert.deepEqual(await states(to), { reviewer: 'same', 'review-squad': 'same' });
  const [, ship] = skills;
  to.agents.knowledge.skillBook.decide(ship.id, true, { ...ship.proposal, filesHash: to.agents.knowledge.skillBook.get(ship.id).proposal.filesHash });
  assert.deepEqual(await states(to), { reviewer: 'same', 'review-squad': 'same' }, 'the yes to what came is no change of the user’s');
  assert.deepEqual((await previewed(to, 'agent', there.id)).files, [], 'and there is nothing to write');
});

test('files with the line ends of Windows, or with their JSON laid out in another way, say the same', async (t) => {
  const from = computer(t);
  const { id } = reviewer(from);
  await written(from, 'agent', id);
  const to = computer(t);
  pulled(from, to);
  await taken(to, 'agent', 'reviewer');
  for (const world of [from, to]) {
    for (const file of files(world)) put(world, file, text(world, file).replaceAll('\n', '\r\n'));
    const settings = JSON.parse(text(world, 'agents/reviewer/agent.json'));
    put(world, 'agents/reviewer/agent.json', JSON.stringify(settings));
    assert.deepEqual(await states(world), { reviewer: 'same' });
  }
  const { files: changed } = await previewed(from, 'agent', id);
  assert.deepEqual(changed, []);
  const late = computer(t);
  pulled(from, late);
  const { id: made } = await taken(late, 'agent', 'reviewer');
  assert.equal(late.agents.store.get(made).instructions, 'Read the change.\n\nThen say what is wrong.');
  assert.equal(late.agents.knowledge.skillBook.stored(made)[1].proposal.files[0].text, '#!/bin/sh\necho ok\n');
});

test('a write changes what changed and takes away what the agent no longer has, and nothing beside it', async (t) => {
  const world = computer(t);
  const { agents, project } = world;
  const { id } = reviewer(world);
  await written(world, 'agent', id);
  put(world, 'agents/reviewer/README.md', 'By hand.');
  put(world, 'agents/reviewer/skills/ship/logo.png', 'a\0b');
  put(world, 'agents/reviewer/skills/ship/.DS_Store', 'x');
  fs.chmodSync(at(world, 'agents/reviewer/INSTRUCTIONS.md'), 0o700);
  agents.update(id, { instructions: 'Read it twice.' });
  const { skillBook } = agents.knowledge;
  skillBook.remove(skillBook.named(id, 'ship').id);
  const { preview, answer } = await written(world, 'agent', id);
  const folder = `${TEAM}/agents/reviewer`;
  assert.deepEqual(preview.files, [{ path: `${folder}/INSTRUCTIONS.md`, text: 'Read it twice.\n', before: 'Read the change.\n\nThen say what is wrong.\n' }]);
  assert.deepEqual(preview.removed, [`${folder}/skills/ship/SKILL.md`, `${folder}/skills/ship/run/go.sh`, `${folder}/skills/ship/logo.png`]);
  assert.deepEqual([answer, preview.folder, preview.branch], [{ ok: true, folder: project, files: 4, projectId: 'p1' }, project, 'main']);
  assert.deepEqual(files(world), ['agents/reviewer/agent.json', 'agents/reviewer/INSTRUCTIONS.md', 'agents/reviewer/README.md']);
  assert.equal(fs.statSync(at(world, 'agents/reviewer/INSTRUCTIONS.md')).mode & 0o100, 0o100);
  assert.deepEqual(fs.readdirSync(path.join(project, '.git')).toSorted(), ['HEAD', 'config'], 'git was not touched');
  assert.deepEqual(fs.readdirSync(project).toSorted(), [TEAM, '.git'].toSorted());
  assert.equal((await itemOf(world, 'reviewer')).state, 'same');
});

test('the JSON of a skill is a text as any: one that is not valid stops nothing, and one laid out in another way is a change', async (t) => {
  const world = computer(t);
  const { id } = reviewer(world);
  const { skillBook } = world.agents.knowledge;
  const words = { name: 'ship', description: 'Ships', body: 'Ship it.' };
  skillBook.restore(id, { ...words, files: [{ path: 'config.json', text: '// where\n{ "to": 1 }\n' }] }, 'me');
  await written(world, 'agent', id);
  skillBook.restore(id, { ...words, files: [{ path: 'config.json', text: '// where\n{"to": 1}\n' }] }, 'me');
  assert.equal((await itemOf(world, 'reviewer')).state, 'changedHere');
  const { preview } = await written(world, 'agent', id);
  assert.deepEqual(
    preview.files.map((file) => file.path),
    [`${TEAM}/agents/reviewer/skills/ship/config.json`],
  );
});

test('a file of a skill that stays goes alone', async (t) => {
  const world = computer(t);
  const { id } = reviewer(world);
  await written(world, 'agent', id);
  const { skillBook } = world.agents.knowledge;
  skillBook.restore(id, { name: 'ship', description: 'Ships "it": well', body: 'Ship it.', files: [{ path: 'stop.sh', text: 'exit\n' }] }, 'me');
  const { preview } = await written(world, 'agent', id);
  assert.deepEqual([preview.files.map((file) => file.path), preview.removed], [[`${TEAM}/agents/reviewer/skills/ship/stop.sh`], [`${TEAM}/agents/reviewer/skills/ship/run/go.sh`]]);
});

test('a write that fails halfway leaves the folder as it was', (t) => {
  const world = computer(t);
  const { project } = world;
  put(world, 'agents/reader/agent.json', 'before');
  put(world, 'agents/reader/old.md', 'old');
  put(world, 'squads', 'a file in the place of a folder');
  const before = files(world);
  const kept = [
    { path: `${TEAM}/agents/reader/agent.json`, text: 'after' },
    { path: `${TEAM}/agents/writer/skills/a/SKILL.md`, text: 'new' },
  ];
  const bad = { path: `${TEAM}/squads/one.json`, text: '{}' };
  assert.throws(() => putTeam(project, { files: [...kept, bad], removed: [], emptied: [] }), /is not a folder, or is a link: nothing was written/);
  const removed = [`${TEAM}/agents/reader/old.md`, `${TEAM}/agents/reader/gone.md`, `${TEAM}/agents/reader`];
  assert.throws(() => putTeam(project, { files: kept, removed, emptied: [`${TEAM}/agents`] }), /is not a file, or is a link/);
  assert.deepEqual(files(world), before);
  assert.deepEqual([text(world, 'agents/reader/agent.json'), text(world, 'agents/reader/old.md')], ['before', 'old']);
  assert.equal(fs.existsSync(at(world, 'agents/writer')), false);
});

test('what changed since the preview is not written', async (t) => {
  const world = computer(t);
  const { id } = reviewer(world);
  const first = await previewed(world, 'agent', id);
  world.agents.update(id, { role: 'Reviews twice' });
  assert.match((await world.ask('write-repository-files', first.token)).error, /changed here or in the repository since this was shown/);
  assert.match((await world.ask('write-repository-files', first.token)).error, /not kept any more/);
  await written(world, 'agent', id);
  world.agents.update(id, { role: 'Reviews' });
  const second = await previewed(world, 'agent', id);
  put(world, 'agents/reviewer/INSTRUCTIONS.md', 'A pull came.');
  assert.match((await world.ask('write-repository-files', second.token)).error, /Look at it again/);
  assert.equal(text(world, 'agents/reviewer/INSTRUCTIONS.md'), 'A pull came.');
  const third = await previewed(world, 'agent', id);
  fs.writeFileSync(path.join(world.project, '.git', 'HEAD'), 'ref: refs/heads/other\n');
  assert.match((await world.ask('write-repository-files', third.token)).error, /Look at it again/, 'another branch is another place');
  assert.equal((await listed(world, KEY)).branch, 'other');
});

test('a skill of the repository says what it is once, and its words wait for a yes of their own', async (t) => {
  const from = computer(t);
  const { id } = reviewer(from);
  await written(from, 'agent', id);
  const to = computer(t);
  pulled(from, to);
  const look = await looked(to, 'agent', 'reviewer');
  const [item] = look.items;
  assert.deepEqual([look.items.length, item.before, item.status], [1, [], 'new']);
  assert.deepEqual(
    item.files.map((file) => file.path),
    ['agent.json', 'INSTRUCTIONS.md', 'skills/ship/SKILL.md', 'skills/ship/run/go.sh'],
  );
  for (const said of [/Skills of the catalog it gets: plain-words\./, /Skills that wait for your yes in its page: ship\./, /waits for your approval/])
    assert.ok(
      item.notes.some((note) => said.test(note)),
      String(said),
    );
});
