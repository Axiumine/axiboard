// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A team folder made by somebody who means harm, and where the app looks for one (src/main/agents/repository): no link
// is followed, nothing large is read, what is wrong is told with its reason, and the rest is still listed.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const paths = require('../testing/paths');
const { remote, temp } = require('./helpers/agent-package-world');
const { gitSync } = require('./helpers/programs');
const { KEY, TEAM, agentFile, at, computer, files, itemOf, listed, looked, previewed, put, reviewer, states, taken, text, written } = require('./helpers/repository-agents-world');

const { RepositoryLinks } = require(paths.file('src/main/agents/repository/links.ts'));
const { RepositoryTeams } = require(paths.file('src/main/agents/repository/service.ts'));
const { workingCopyOf } = require(paths.file('src/main/agents/repository-key.ts'));

function reader(world, id = 'reader', more = {}) {
  put(world, `agents/${id}/agent.json`, agentFile(more));
  put(world, `agents/${id}/INSTRUCTIONS.md`, 'Read.\n');
}
const squad = (more = {}) => ({
  version: 1,
  name: 'Team',
  purpose: 'p',
  how: '',
  members: [
    { agent: 'debugger', part: '' },
    { agent: 'financial-analyst', part: '' },
  ],
  ...more,
});
const counted = ({ database }) => database.prepare('SELECT COUNT(*) AS n FROM agent_profiles').get().n;

test('a link in the place of a folder, of a file or of a skill is not followed, and says so', async (t) => {
  const world = computer(t);
  const outside = path.join(world.home, 'secret');
  fs.mkdirSync(outside);
  fs.writeFileSync(path.join(outside, 'INSTRUCTIONS.md'), 'SENTINEL');
  fs.writeFileSync(path.join(outside, 'agent.json'), JSON.stringify(agentFile({ name: 'SENTINEL' })));
  reader(world);
  for (const id of ['one', 'two', 'three', 'four']) reader(world, id);
  fs.symlinkSync(outside, at(world, 'agents/linked'));
  fs.rmSync(at(world, 'agents/one/INSTRUCTIONS.md'));
  fs.symlinkSync(path.join(outside, 'INSTRUCTIONS.md'), at(world, 'agents/one/INSTRUCTIONS.md'));
  fs.mkdirSync(at(world, 'agents/two/skills'));
  fs.symlinkSync(outside, at(world, 'agents/two/skills/ship'));
  fs.symlinkSync(outside, at(world, 'agents/three/skills'));
  put(world, 'agents/four/skills/ship/SKILL.md', '---\nname: ship\ndescription: Ships\n---\n\nShip.\n');
  fs.symlinkSync(path.join(outside, 'agent.json'), at(world, 'agents/four/skills/ship/run.sh'));
  fs.mkdirSync(at(world, 'squads'));
  fs.symlinkSync(path.join(outside, 'agent.json'), at(world, 'squads/linked.json'));
  const { items } = await listed(world);
  assert.equal(items.length, 7);
  for (const { id, state, reason } of items) {
    if (id === 'reader') assert.equal(state, 'new');
    else assert.ok(state === 'unreadable' && /link/.test(reason), `${id}: ${state} ${reason}`);
  }
  assert.equal(JSON.stringify(items).includes('SENTINEL'), false);
  for (const id of ['linked', 'one', 'two', 'three', 'four']) assert.match((await looked(world, 'agent', id)).error, /link/, id);
});

test('a team folder that is a link is neither read nor written, and one of its folders neither', async (t) => {
  for (const name of ['', 'agents', 'squads']) {
    const world = computer(t);
    const { id } = reviewer(world);
    const elsewhere = path.join(world.home, 'elsewhere');
    fs.mkdirSync(elsewhere);
    if (name) fs.mkdirSync(path.join(world.project, TEAM));
    fs.symlinkSync(elsewhere, path.join(world.project, TEAM, name));
    const { problem, items } = await listed(world);
    assert.match(problem, /is not a folder, or is a link: a link is not followed/, name);
    assert.deepEqual(items, []);
    assert.match((await previewed(world, 'agent', id)).error, /link/);
    assert.deepEqual(fs.readdirSync(elsewhere), []);
  }
});

test('a link put in the way after the preview stops the write, and nothing is written outside', async (t) => {
  const world = computer(t);
  const { id } = reviewer(world);
  const { token } = await previewed(world, 'agent', id);
  const elsewhere = path.join(world.home, 'elsewhere');
  fs.mkdirSync(elsewhere);
  fs.mkdirSync(at(world, 'agents'), { recursive: true });
  fs.symlinkSync(elsewhere, at(world, 'agents/reviewer'));
  assert.equal(typeof (await world.ask('write-repository-files', token)).error, 'string');
  assert.deepEqual(fs.readdirSync(elsewhere), []);
  assert.equal(world.database.prepare('SELECT COUNT(*) AS n FROM agent_repository_links').get().n, 0);
});

test('a write that the disk refuses leaves no link and no file', async (t) => {
  const world = computer(t);
  const { id } = reviewer(world);
  const { token } = await previewed(world, 'agent', id);
  const { writeFileSync } = fs;
  t.mock.method(fs, 'writeFileSync', (file, ...rest) => {
    if (String(file).endsWith('go.sh')) throw new Error('ENOSPC: no space left');
    return writeFileSync(file, ...rest);
  });
  assert.match((await world.ask('write-repository-files', token)).error, /ENOSPC/);
  assert.deepEqual([files(world), fs.existsSync(path.join(world.project, TEAM))], [[], false]);
  assert.equal(world.database.prepare('SELECT COUNT(*) AS n FROM agent_repository_links').get().n, 0);
});

test('names that are no names, broken files and texts with a conflict are told one by one', async (t) => {
  const world = computer(t);
  const wrong = {
    'agents/Reader/agent.json': /not in lower case/,
    'agents/con/agent.json': /not in lower case/,
    'agents/..hidden/agent.json': /not in lower case/,
    'squads/A b.json': /not in lower case/,
    'squads/array.json': /not a squad|version is not known/,
    'squads/newer.json': /newer Axiboard/,
    'squads/broken.json': /not valid JSON/,
    'squads/conflict.json': /conflict/,
    'squads/alone.json': /./,
  };
  for (const file of Object.keys(wrong)) put(world, file, '[]');
  put(world, 'squads/newer.json', { ...squad(), version: 2 });
  put(world, 'squads/broken.json', '{"version": 1,');
  put(
    world,
    'squads/alone.json',
    squad({
      members: [
        { agent: '../../etc', part: '' },
        { agent: 'debugger', part: '' },
      ],
    }),
  );
  const conflict = '<<<<<<< HEAD\nRead.\n=======\nWrite.\n>>>>>>> theirs\n';
  put(world, 'squads/conflict.json', conflict);
  for (const id of ['instructions', 'manifest', 'skill', 'script']) reader(world, id);
  put(world, 'agents/instructions/INSTRUCTIONS.md', conflict);
  put(world, 'agents/manifest/agent.json', conflict.replaceAll('\n', '\r\n'));
  put(world, 'agents/skill/skills/ship/SKILL.md', conflict);
  put(world, 'agents/script/skills/ship/SKILL.md', '---\nname: ship\ndescription: Ships\n---\n\nShip.\n');
  put(world, 'agents/script/skills/ship/run.sh', conflict);
  reader(world, 'whole', { version: 2 });
  reader(world, 'other-format', { format: 'else' });
  reader(world, 'no-name', { name: '' });
  put(world, 'agents/empty/README.md', '');
  reader(world, 'about-git');
  put(world, 'agents/about-git/INSTRUCTIONS.md', 'Look for\n<<<<<<< in the files.\n');
  put(world, 'agents/README.md', 'By hand.');
  put(world, 'squads/notes.txt', 'By hand.');
  const byId = new Map((await listed(world)).items.map((item) => [item.id, item]));
  for (const [file, reason] of Object.entries(wrong)) {
    const id = file.startsWith('agents') ? file.split('/')[1] : path.basename(file, '.json');
    const item = byId.get(id);
    if (id === 'alone') assert.match((await looked(world, 'squad', id)).error, /neither in this repository/);
    else assert.ok(item.state === 'unreadable' && reason.test(item.reason), `${file}: ${JSON.stringify(item)}`);
  }
  for (const id of ['instructions', 'manifest', 'skill', 'script']) assert.match(byId.get(id).reason, /marks of a conflict of git: resolve it first/, id);
  assert.match(byId.get('whole').reason, /complete export/);
  for (const id of ['other-format', 'no-name', 'empty']) assert.equal(byId.get(id).state, 'unreadable', id);
  assert.equal(byId.get('about-git').state, 'new', 'a text may speak of git');
  assert.equal(
    [...byId.keys()].some((id) => /README|notes/.test(id)),
    false,
  );
  assert.match((await looked(world, 'agent', '../../etc')).error, /not in the folder/);
  assert.equal(counted(world), 0);
});

test('what is large is not read: a file, a folder with many files, a folder with many agents, and all of them together', async (t) => {
  const world = computer(t);
  reader(world, 'large');
  fs.truncateSync(at(world, 'agents/large/INSTRUCTIONS.md'), 19_000_000);
  reader(world, 'larger');
  fs.writeFileSync(at(world, 'agents/larger/movie.bin'), '');
  fs.truncateSync(at(world, 'agents/larger/movie.bin'), 5_000_000_000);
  put(world, 'squads/large.json', '');
  fs.truncateSync(at(world, 'squads/large.json'), 200_000);
  const byId = new Map((await listed(world)).items.map((item) => [`${item.what} ${item.id}`, item.reason]));
  assert.match(byId.get('agent large'), /too large/);
  assert.match(byId.get('agent larger'), /too large/);
  assert.match(byId.get('squad large'), /too large/);
  const together = computer(t);
  for (const id of ['a', 'b', 'c', 'd', 'e']) {
    reader(together, id);
    fs.writeFileSync(at(together, `agents/${id}/movie.bin`), '');
    fs.truncateSync(at(together, `agents/${id}/movie.bin`), 4_990_000);
  }
  put(together, 'squads/team.json', `${JSON.stringify(squad())}${' '.repeat(90_000)}`);
  const reasons = (await listed(together)).items.map(({ id, reason }) => [id, /too large/.test(reason)]);
  assert.equal(reasons.filter(([, isLarge]) => !isLarge).length, 4, 'four are read, and then no more');
  assert.deepEqual(reasons.at(-1), ['team', true]);
  const many = computer(t);
  fs.mkdirSync(at(many, 'agents'), { recursive: true });
  for (let index = 0; index <= 500; index += 1) fs.mkdirSync(at(many, `agents/a${index}`));
  assert.match((await listed(many)).problem, /more than 500 entries/);
});

test('what has too much for one agent is not read: lines in a file or in all of them, bytes and files', async (t) => {
  const world = computer(t);
  const skill = (id, files) => {
    reader(world, id);
    put(world, `agents/${id}/skills/big/SKILL.md`, '---\nname: big\ndescription: Big\n---\n\nRead.\n');
    for (const [name, content] of files) put(world, `agents/${id}/skills/big/${name}`, content);
  };
  skill('long', [['lines.txt', 'y\n'.repeat(20_001)]]);
  skill('last', [['lines.txt', `${'y\n'.repeat(20_000)}y`]]);
  skill('fits', [['lines.txt', 'y\n'.repeat(20_000)]]);
  skill(
    'many-lines',
    Array.from({ length: 5 }, (_, index) => [`lines-${index}.txt`, 'y\n'.repeat(20_000)]),
  );
  skill(
    'many-files',
    Array.from({ length: 500 }, (_, index) => [`note-${index}.txt`, 'y\n']),
  );
  reader(world, 'heavy');
  fs.writeFileSync(at(world, 'agents/heavy/movie.bin'), '');
  fs.truncateSync(at(world, 'agents/heavy/movie.bin'), 5_000_001);
  const byId = new Map((await listed(world)).items.map((item) => [item.id, item]));
  assert.match(byId.get('long').reason, /^skills\/big\/lines\.txt has more than 20000 lines: it is too long to be read\.$/);
  assert.match(byId.get('last').reason, /more than 20000 lines/);
  assert.equal(byId.get('fits').state, 'new', byId.get('fits').reason);
  assert.match(byId.get('many-lines').reason, /^many-lines has more than 100000 lines in all its files/);
  assert.match(byId.get('many-files').reason, /more than 500 files/);
  assert.match(byId.get('heavy').reason, /too large: it has more than 5 MB/);
  assert.match((await looked(world, 'agent', 'long')).error, /lines\.txt has more than 20000 lines/);
  assert.equal(counted(world), 0);
});

test('a notice of a licence that is too long to be read stops a write', async (t) => {
  const world = computer(t);
  reader(world);
  const { id } = await taken(world, 'agent', 'reader');
  put(world, 'agents/reader/NOTICE.txt', 'y\n'.repeat(20_001));
  assert.match((await previewed(world, 'agent', id)).error, /NOTICE\.txt has more than 20000 lines/);
});

test('an agent that another one claims to be takes nothing of it, and two folders that claim one address are one row with its folder', async (t) => {
  const world = computer(t);
  reader(world, 'financial-analyst', { name: 'Financial analyst' });
  put(world, 'agents/financial-analyst/skills/ship/SKILL.md', '---\nname: ship\ndescription: Ships\n---\n\nShip.\n');
  const { id } = await taken(world, 'agent', 'financial-analyst');
  const made = world.agents.store.get(id);
  assert.deepEqual([made.approved, made.catalogId, made.permissions, world.agents.knowledge.skillBook.stored(id)[0].on], [false, null, {}, false]);
  remote(world.attached, 'https://example.com/fernwood/shop.git');
  fs.mkdirSync(path.join(world.attached, TEAM, 'agents', 'stranger'), { recursive: true });
  const all = await world.ask('get-repository-agents');
  assert.equal(all.length, 1);
  assert.ok([world.project, world.attached].includes(all[0].folder));
});

/** The teams of a computer with projects and folders of the test. */
function teamsOf(world, projects, answers = async () => true) {
  let number = 0;
  const runners = { defaultCli: () => 'claude', isCliEnabled: () => true, codexModels: () => null };
  return new RepositoryTeams({
    ...{ ...runners, answers, agents: world.agents, links: new RepositoryLinks(world.database) },
    projectIds: () => Object.keys(projects),
    foldersOf: (id) => projects[id],
    knownFolders: () => [],
    newId: () => {
      number += 1;
      return `id-${number}`;
    },
  });
}

function git(cwd, ...args) {
  const env = { ...process.env, HOME: cwd, GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: '/dev/null', GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't@example.com', GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@example.com' };
  return gitSync(['-c', 'commit.gpgsign=false', ...args], { cwd, env, stdio: ['ignore', 'pipe', 'pipe'], encoding: 'utf8' });
}

test('the main checkout is the one that is read, else the first worktree, from any folder inside it', async (t) => {
  const world = computer(t);
  // Git writes the real path of a worktree, and the temporary folder of a Mac is a link.
  const root = fs.realpathSync(temp(t));
  const [main, one, two] = ['shop', 'shop-one', 'shop-two'].map((name) => path.join(root, name));
  fs.mkdirSync(main);
  git(main, 'init', '-q', '-b', 'main');
  git(main, 'commit', '-q', '--allow-empty', '-m', 'first');
  git(main, 'worktree', 'add', '-q', '-b', 'feat/one', one);
  git(main, 'worktree', 'add', '-q', '-b', 'feat/two', two);
  const inside = path.join(main, 'packages', 'web');
  fs.mkdirSync(inside, { recursive: true });
  const placed = async (projects) => (await teamsOf(world, projects).list()).map(({ name, folder, branch, projectIds, problem }) => [name, path.basename(folder), branch, projectIds, problem]);
  assert.deepEqual(await placed({ p1: [one, main], p2: [two] }), [['shop', 'shop', 'main', ['p1', 'p2'], '']]);
  assert.deepEqual(await placed({ p1: [two, one] }), [['shop', 'shop-two', 'feat/two', ['p1'], '']]);
  assert.deepEqual(await placed({ p1: [inside] }), [['shop', 'shop', 'main', ['p1'], '']]);
  assert.deepEqual(workingCopyOf(one), { root: one, isMain: false, branch: 'feat/one' });
  const { id } = reviewer(world);
  const teams = teamsOf(world, { p1: [inside] });
  await teams.list();
  const { token, files: shown } = await teams.preview(main, 'agent', id);
  await teams.write(token);
  assert.ok(shown.every((file) => file.path.startsWith(`${TEAM}/`)));
  assert.ok(fs.existsSync(path.join(main, TEAM, 'agents', 'reviewer', 'agent.json')));
  assert.deepEqual(git(main, 'status', '--porcelain').trim(), `?? ${TEAM}/`, 'nothing is staged or committed');
});

test('a write names the project that has the very folder it wrote in, and none when there is no such project', async (t) => {
  const world = computer(t);
  const root = fs.realpathSync(temp(t));
  const [main, worktree] = ['shop', 'shop-one'].map((name) => path.join(root, name));
  fs.mkdirSync(main);
  git(main, 'init', '-q', '-b', 'main');
  git(main, 'commit', '-q', '--allow-empty', '-m', 'first');
  git(main, 'worktree', 'add', '-q', '-b', 'feat/one', worktree);
  const inside = path.join(main, 'packages');
  fs.mkdirSync(inside);
  const { id } = reviewer(world);
  const writtenIn = async (projects) => {
    const teams = teamsOf(world, projects);
    await teams.list();
    const { token } = await teams.preview(main, 'agent', id);
    const { folder, projectId } = await teams.write(token);
    return [folder, projectId];
  };
  assert.deepEqual(await writtenIn({ p1: [worktree], p2: [inside, main], p3: [main] }), [main, 'p2']);
  assert.deepEqual(await writtenIn({ p1: [inside] }), [main, null]);
});

test('a folder outside git is its own place, as one of Mercurial', async (t) => {
  const world = computer(t);
  const hg = path.join(temp(t), 'ledger');
  fs.mkdirSync(path.join(hg, '.hg'), { recursive: true });
  const teams = teamsOf(world, { p1: [hg] });
  const [place] = await teams.list();
  assert.deepEqual([place.repository, place.folder, place.branch, place.name], [hg, hg, '', 'ledger']);
  const { token } = await teams.preview(hg, 'agent', reviewer(world).id);
  assert.equal((await teams.write(token)).folder, hg);
  assert.ok(fs.existsSync(path.join(hg, TEAM, 'agents', 'reviewer')));
});

test('a folder that does not answer is not touched, and says so; the others are read', async (t) => {
  const world = computer(t);
  reader(world);
  let isThere = false;
  const teams = teamsOf(world, { p1: [world.attached, world.project], p2: [world.attached] }, async (folder) => isThere || folder === world.project);
  const [read, silent] = await teams.list();
  assert.deepEqual([read.repository, read.items.length, read.problem], [KEY, 1, '']);
  assert.deepEqual(silent, { repository: world.attached, name: 'lantern-infra', folder: world.attached, branch: '', projectIds: ['p1', 'p2'], items: [], problem: 'This folder does not answer. Is its disk connected?' });
  await assert.rejects(teams.look(world.attached, { what: 'agent', id: 'reader', replace: false }), /not in the list any more/);
  isThere = true;
  await teams.list();
  isThere = false;
  await assert.rejects(teams.look(world.attached, { what: 'agent', id: 'reader', replace: false }), /does not answer/);
});

test('a project whose folder is gone has no row, and an agent whose name cannot be a folder is not written', async (t) => {
  const world = computer(t);
  assert.deepEqual(await teamsOf(world, { p1: [path.join(world.root, 'gone')] }).list(), []);
  const { id } = world.agents.create({ name: 'Con', instructions: 'Read.' });
  assert.match((await previewed(world, 'agent', id)).error, /cannot be the name of a folder on every computer/);
  await written(world, 'agent', reviewer(world).id);
  assert.deepEqual([await states(world), (await itemOf(world, 'reviewer')).name], [{ reviewer: 'same' }, 'Reviewer']);
  assert.match(text(world, 'agents/reviewer/agent.json'), /"name": "Reviewer"/);
});
