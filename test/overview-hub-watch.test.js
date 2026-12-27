// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What makes a source of the Overview old, and who is told (src/main/overview/hub.ts): the app's events, a rest between
// two reads, the repositories that are watched while somebody looks, and the remote the user chooses for one of them.
const { afterEach, mock, test } = require('node:test');
const assert = require('node:assert/strict');
const { heldReader, pass, settle, START, startHub } = require('../testing/overview-hub-rig');

afterEach(() => mock.timers.reset());

const CHANGED = 'overview-source-changed';
const REPO = 'git-graph-repo-changed';

/** A reader that watches one repository and takes `ms` to be read. */
function repoReader(watches, ms = 0) {
  const reader = {
    kind: 'heavy',
    events: [],
    count: 0,
    watches,
    async read(_project, { watch }) {
      await watch('git', '/work/one');
      reader.count += 1;
      if (ms)
        await new Promise((resolve) => {
          setTimeout(resolve, ms);
        });
      return { value: reader.count };
    },
  };
  return reader;
}
const plain = (events, about = {}) => {
  const reader = { kind: 'heavy', events, count: 0, ...about };
  return Object.assign(reader, {
    read: async () => {
      reader.count += 1;
      return { value: reader.count };
    },
  });
};

test('an event tells the sources of its project once in 300 ms; one of no project tells all of them', async () => {
  const { hub, heard } = startHub({ a: plain(['x']), b: plain(['x', 'y']), c: plain(['y']) });
  hub.hear('x', ['p1']);
  assert.deepEqual(await heard(), [], 'nothing was read: nobody has an old answer');
  for (const [project, source] of [
    ['p1', 'a'],
    ['p1', 'b'],
    ['p2', 'b'],
    ['p2', 'c'],
  ])
    await hub.read(project, source);
  hub.hear('x', ['p1']);
  hub.hear('y', ['p1']);
  hub.hear('x', ['s1']);
  assert.deepEqual(await heard(), [[CHANGED, 'p1', ['a', 'b']]], 'by its id, and by the id of its session');
  hub.hear('y', [{ projectId: 'p2' }]);
  hub.hear('x', ['alone']);
  hub.hear('z', ['p1']);
  assert.deepEqual(await heard(), [[CHANGED, 'p2', ['b', 'c']]], 'a session in no project tells nobody');
  hub.hear('y', ['p2']);
  hub.hear('x', []);
  hub.hear('x', ['nobody knows this id']);
  assert.deepEqual(
    await heard(),
    [
      [CHANGED, 'p2', ['c']],
      [CHANGED, null, ['a', 'b']],
    ],
    'what is told to all is not told again to one',
  );
});

test('a source that rests is read again only after its rest, and is told then, or when it is forced', async () => {
  const reader = plain(['step'], { rest: 15_000 });
  const { hub, heard } = startHub({ a: reader });
  await hub.read('p1', 'a');
  await pass(1000);
  hub.hear('step', ['s1']);
  hub.hear('step', ['s1']);
  await hub.read('p1', 'a');
  assert.equal(reader.count, 1);
  assert.deepEqual(await heard(), []);
  await pass(14_000);
  assert.deepEqual(await heard(), [[CHANGED, 'p1', ['a']]]);
  await hub.read('p1', 'a');
  assert.equal(reader.count, 2);
  await pass(1000);
  hub.hear('step', ['s1']);
  await hub.read('p1', 'a', { force: true });
  assert.equal(reader.count, 3, 'who asks to read it again does not wait for the rest');
});

test('an event during the read of a source that rests: who asks has that read, and is told after the rest', async () => {
  const reader = heldReader({ events: ['step'], rest: 15_000 });
  const { hub, heard } = startHub({ a: reader });
  const first = hub.read('p1', 'a');
  await settle();
  hub.hear('step', ['s1']);
  const second = hub.read('p1', 'a');
  reader.reads[0].end({ value: 1 });
  assert.deepEqual([(await first).value, (await second).value], [1, 1]);
  assert.equal(reader.reads.length, 1);
  assert.deepEqual(await heard(), []);
  await pass(15_000);
  assert.deepEqual(await heard(), [[CHANGED, 'p1', ['a']]]);
});

test('a change in a repository is told after a rest, with its files only to who shows them', async () => {
  const readers = { files: repoReader('files'), commits: repoReader('commits'), none: repoReader(undefined) };
  const { hub, heard, watched } = startHub(readers);
  for (const name of Object.keys(readers)) await hub.read('p1', name);
  assert.deepEqual(
    watched,
    [
      ['git', '/work/one', 120_000],
      ['git', '/work/one', 120_000],
    ],
    'a reader that watches nothing has nothing watched',
  );
  hub.hear(REPO, ['/work/one', { workingTree: true }]);
  hub.hear(REPO, ['/work/other']);
  hub.hear(REPO, [null]);
  assert.deepEqual(await heard(), [], 'not before three seconds from the read');
  await pass(3000);
  assert.deepEqual(await heard(), [[CHANGED, 'p1', ['files']]]);
  hub.hear(REPO, ['/work/one']);
  assert.deepEqual(await heard(), [[CHANGED, 'p1', ['files', 'commits']]], 'and at once when it has rested');
  await hub.read('p1', 'files');
  assert.equal(readers.files.count, 2);
});

test('a read that took long rests five times as long, a minute at most', async () => {
  const { hub, heard } = startHub({ slow: repoReader('files', 4000), slower: repoReader('files', 30_000) });
  const asked = [hub.read('p1', 'slow'), hub.read('p1', 'slower')];
  await pass(30_000);
  await Promise.all(asked);
  hub.hear(REPO, ['/work/one']);
  assert.deepEqual(await heard(), [[CHANGED, 'p1', ['slow']]], 'its 20 seconds are over');
  await pass(58_000);
  assert.deepEqual(await heard(), []);
  await pass(2000);
  assert.deepEqual(await heard(), [[CHANGED, 'p1', ['slower']]]);
});

test('a change heard while the repository is read is told after it, and the next who asks reads again', async () => {
  const reader = heldReader({ watches: 'files' });
  const { hub, heard } = startHub({ a: reader });
  const first = hub.read('p1', 'a');
  await settle();
  await reader.reads[0].tools.watch('hg', '/work/one');
  hub.hear(REPO, ['/work/one']);
  assert.deepEqual(await heard(), []);
  const second = hub.read('p1', 'a');
  reader.reads[0].end({ value: 1 });
  assert.equal((await first).value, 1);
  await settle();
  reader.reads[1].end({ value: 2 });
  assert.equal((await second).value, 2);
});

test('two minutes after nobody asked for it, a repository is told of no more, and its source is read again', async () => {
  const reader = repoReader('files');
  reader.maxAge = 600_000;
  const { hub, heard, watched } = startHub({ a: reader });
  await hub.read('p1', 'a');
  await pass(100_000);
  await hub.read('p1', 'a');
  assert.equal(reader.count, 1);
  assert.equal(watched.length, 2, 'who has a kept answer keeps its repositories watched');
  await pass(110_000);
  hub.hear(REPO, ['/work/one']);
  assert.deepEqual(await heard(), [[CHANGED, 'p1', ['a']]]);
  await hub.read('p1', 'a');
  assert.equal(reader.count, 2);
  await pass(130_000);
  hub.hear(REPO, ['/work/one']);
  assert.deepEqual(await heard(), []);
  await hub.read('p1', 'a');
  assert.equal(reader.count, 3);
  await pass(130_000);
  await hub.read('p1', 'a');
  assert.equal(reader.count, 4, 'nobody was watching: it may have changed without a word');
});

test('a watch that never starts takes nothing from the others: the read ends at its time', async () => {
  const { hub } = startHub({ a: repoReader('files') }, { watch: () => new Promise(() => undefined) });
  const asked = hub.read('p1', 'a');
  await pass(60_000);
  assert.deepEqual(await asked, { state: 'error', message: 'It did not answer within 60 seconds.' });
});

test('the projects changed: what was read of other folders is old, and what is held of one that is gone goes', async () => {
  const reader = plain([]);
  const { hub, heard, projects } = startHub({ a: reader, b: plain(['x']), c: plain([]) });
  for (const [project, source] of [
    ['p1', 'a'],
    ['p1', 'b'],
    ['p2', 'a'],
    ['p2', 'b'],
  ])
    await hub.read(project, source);
  projects.set('p1', { ...projects.get('p1'), folders: ['/work/one-web'] });
  projects.delete('p2');
  hub.hear('projects-changed', ['sessions']);
  assert.deepEqual(await heard(), [], 'the lists of sessions change many times a minute: the projects are as they were');
  hub.hear('projects-changed', []);
  hub.hear('projects-changed', []);
  assert.deepEqual(await heard(), [[CHANGED, 'p1', ['a', 'b']]]);
  await hub.read('p1', 'a');
  assert.equal(reader.count, 3);
  hub.hear('projects-changed', []);
  assert.deepEqual(await heard(), [[CHANGED, 'p1', ['b']]], 'the one read since is of the new folders');
});

test('a forced read is told to nobody of a project that went meanwhile, nor is what an event said of it', async () => {
  const reader = heldReader({ events: ['x'], watches: 'files' });
  const { hub, heard } = startHub({ a: reader });
  const asked = hub.read('p1', 'a', { force: true });
  await settle();
  await reader.reads[0].tools.watch('git', '/work/one');
  reader.reads[0].tools.soFar('so far');
  assert.equal((await asked).value, 'so far');
  hub.hear('x', ['p1']);
  hub.hear(REPO, ['/work/one']);
  hub.forget('p1');
  reader.reads[0].end({ value: 1 });
  await pass(5000);
  assert.deepEqual(await heard(), []);
});

test('another remote chosen for a repository drops what was read of the one before', async () => {
  const rows = (...paths) => ({ parts: paths.map((repoPath) => ({ service: 'github', repoPath, items: [repoPath] })) });
  const answers = { pulls: [{ value: rows('/work/one', '/work/one-api') }], issues: [{ value: rows('/work/one') }], other: [{ value: rows('/work/one') }] };
  const source = (name) => ({ kind: 'now', events: name === 'other' ? [] : ['chosen-remote-changed'], read: async () => answers[name].shift() ?? Promise.reject(new Error('offline')) });
  const { hub } = startHub({ pulls: source('pulls'), issues: source('issues'), other: source('other'), empty: source('pulls') });
  const lastOf = async (name) => (await hub.read('p1', name)).last?.value ?? null;
  for (const name of ['pulls', 'issues', 'other', 'empty']) await hub.read('p1', name);
  hub.hear('chosen-remote-changed', ['p1', 'github', '/work/one']);
  hub.hear('chosen-remote-changed', ['p2', 'github', '/work/one']);
  assert.deepEqual(await lastOf('pulls'), rows('/work/one-api'));
  assert.equal(await lastOf('issues'), null);
  assert.deepEqual(await lastOf('other'), rows('/work/one'), 'what does not come from a remote stays');
});

test('a reader has the sessions, the clock and the repositories of its project', async () => {
  const reader = heldReader();
  const { hub } = startHub({ a: reader }, { ask: (...asked) => ({ asked }) });
  void hub.read('p1', 'a');
  await settle();
  const { tools, project } = reader.reads[0];
  assert.deepEqual(await tools.ask('get-plan', 'p1'), { asked: ['get-plan', 'p1'] });
  assert.deepEqual([...tools.sessionIds()], ['s1']);
  assert.equal(tools.now(), START);
  assert.equal(tools.last, null);
  assert.equal(project.name, 'One');
  mock.timers.reset();
  const [first, ...others] = await tools.repos('git');
  assert.equal(others.length, 1);
  assert.equal(first.unread.isKnown, false, 'a folder that is not there is not taken for one without a repository');
});
