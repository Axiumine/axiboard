// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// How a source of the Overview reads several repositories (src/main/overview/repo-parts.ts): each by itself, those that fail
// with what they gave before, a slow one without hiding the others, a service nobody is signed in to as one part.
const { test, afterEach, mock } = require('node:test');
const assert = require('node:assert/strict');
const { NOW, readTools, repoOn, SourceError } = require('../testing/overview-reader-rig');
const paths = require('../testing/paths');

const { readParts, withoutRepo } = require(paths.file('src/main/overview/repo-parts'));

afterEach(() => {
  mock.timers.reset();
});
const settle = async () => {
  for (let i = 0; i < 40; i++) await Promise.resolve();
};

const HUB = 'github.com';
const LAB = 'gitlab.example.com';
const hub = (...names) => names.map((name) => repoOn(HUB, `acme/${name}`));
const lab = (...names) => names.map((name) => repoOn(LAB, `group/${name}`));
const local = (...names) => names.map((name) => ({ path: `/w/${name}`, name, key: `/w/${name}/.git` }));
/** A folder that could not be read; `isKnown` when it was before. */
const unread = (repo, more = {}) => ({ ...repo, unread: { message: 'It is on a disk that does not answer.', isKnown: false, ...more } });

/** A plan whose repositories answer by their name: a function, an error, or their items. */
const plan = (answers, { services = ['github', 'gitlab'], ...more } = {}) => ({
  none: 'No repository in this project',
  services: Object.fromEntries(
    services.map((service) => [
      service,
      {
        signIn: `Sign in to ${service}`,
        read: async ({ name }, ...tools) => {
          const answer = answers[name];
          if (answer instanceof Error) throw answer;
          return typeof answer === 'function' ? answer(...tools) : { items: answer ?? [], total: (answer ?? []).length };
        },
      },
    ]),
  ),
  ...more,
});
const coded = (code, message = `failed: ${code}`) => new SourceError(message, { code });
const inShort = ({ value }) => value.parts.map(({ name, items, failed }) => [name, items, failed?.message]);

test('each repository is a part of its own, and one that fails keeps what it gave before, with the time of that', async () => {
  const { tools } = readTools({ repos: { github: hub('app', 'lib', 'new'), gitlab: lab('shop') } });
  const first = await readParts(tools, plan({ app: [1], lib: [2, 3], new: coded('gh-failed', 'HTTP 502'), shop: () => ({ items: [4], total: 90, isCut: true }) }));
  assert.deepEqual(first.value.parts[1], { key: 'github.com/acme/lib', name: 'lib', service: 'github', repoPath: '/w/lib', remote: 'origin', items: [2, 3], total: 2, readAt: NOW });
  assert.deepEqual(first.value.parts[2], { key: 'github.com/acme/new', name: 'new', service: 'github', repoPath: '/w/new', items: [], total: 0, readAt: null, failed: { message: 'HTTP 502' } });
  assert.deepEqual([first.value.parts[3].total, first.value.parts[3].isCut, first.failures.length], [90, true, 1]);
  const later = readTools({ repos: { github: hub('app', 'lib'), gitlab: lab('shop') }, last: first.value, now: () => NOW + 60_000 });
  const second = await readParts(later.tools, plan({ app: [7], lib: new SourceError('No more requests', { code: 'rate-limited', resetAt: NOW + 5 }), shop: new Error('') }));
  assert.deepEqual(second.value.parts[0].readAt, NOW + 60_000);
  assert.deepEqual(second.value.parts[1], { ...first.value.parts[1], failed: { message: 'No more requests', until: NOW + 5 } });
  assert.deepEqual([second.value.parts[2].items, second.value.parts[2].isCut, second.value.parts[2].readAt], [[4], true, NOW]);
  assert.equal(second.value.parts.length, 3, 'one that is no longer in the project is not kept');
});

test('a project with none says so, and when none can be read the source fails with what can be tried again first', async () => {
  assert.deepEqual(await readParts(readTools().tools, plan({})), { missing: 'No repository in this project' });
  const soon = new SourceError('In a while', { resetAt: NOW + 30_000 });
  const { tools } = readTools({ repos: { github: hub('app', 'lib'), gitlab: lab('shop') } });
  await assert.rejects(readParts(tools, plan({ app: new SourceError('In an hour', { resetAt: NOW + 3_600_000 }), lib: soon, shop: coded('glab-auth') })), soon);
  // A folder that is gone may be none of them: what the known ones say comes before it.
  const down = coded('gh-failed', 'HTTP 502');
  const gone = readTools({ repos: { github: [unread(repoOn(HUB, 'x/gone')), ...hub('app')] } });
  await assert.rejects(readParts(gone.tools, plan({ app: down })), down);
  await assert.rejects(readParts(readTools({ repos: { github: [unread(repoOn(HUB, 'x/gone'))] } }).tools, plan({})), /a disk that does not answer/);
});

test('a login or a program that is missing is one part of its service while the other answers', async () => {
  const repos = { github: hub('app', 'lib'), gitlab: lab('shop') };
  const signedOut = await readParts(readTools({ repos }).tools, plan({ app: coded('gh-auth'), lib: coded('gh-auth'), shop: [1] }));
  assert.deepEqual(inShort(signedOut), [
    ['shop', [1], undefined],
    ['GitHub', [], 'Sign in to github'],
  ]);
  assert.deepEqual([signedOut.value.parts[1].service, signedOut.value.parts[1].repoPath, signedOut.failures], ['github', '', []], 'to ask again in a minute would change nothing');
  const missing = await readParts(readTools({ repos }).tools, plan({ app: [1], lib: [], shop: coded('glab-missing') }));
  assert.equal(inShort(missing)[2][2], 'The GitLab CLI (glab) is not installed on this computer.');
  // With something to show of before, each repository keeps it and says why it is not of now.
  const before = await readParts(readTools({ repos }).tools, plan({ app: [1], lib: [2], shop: [3] }));
  const after = await readParts(readTools({ repos, last: before.value }).tools, plan({ app: coded('gh-auth'), lib: coded('gh-auth'), shop: [3] }));
  assert.deepEqual(inShort(after), [
    ['app', [1], 'Sign in to github'],
    ['lib', [2], 'Sign in to github'],
    ['shop', [3], undefined],
  ]);
  // One repository alone that wants a login is not the whole service.
  assert.deepEqual(inShort(await readParts(readTools({ repos }).tools, plan({ app: [1], lib: coded('gh-auth', 'gh says no'), shop: [] })))[1], ['lib', [], 'gh says no']);
});

test('with nothing to ask with at all the card says what is missing, and offers a login only where that would do', async () => {
  const github = { github: hub('app') };
  const signIn = (service) => ({ act: { label: 'Sign in', action: { op: 'sign-in', service } } });
  assert.deepEqual(await readParts(readTools({ repos: github }).tools, plan({ app: coded('gh-auth') })), { missing: 'Sign in to github', ...signIn('github'), isSignedOut: true });
  assert.deepEqual(await readParts(readTools({ repos: github }).tools, plan({ app: coded('gh-missing') })), { missing: 'The GitHub CLI (gh) is not installed on this computer.', isSignedOut: true });
  assert.deepEqual(await readParts(readTools({ repos: { gitlab: lab('shop') } }).tools, plan({ shop: coded('glab-auth') })), { missing: 'Sign in to gitlab', ...signIn('gitlab'), isSignedOut: true });
  const hg = plan({ old: coded('hg-missing') }, { services: ['hg'] });
  assert.deepEqual(await readParts(readTools({ repos: { hg: local('old') } }).tools, hg), { missing: 'Sign in to hg', isSignedOut: true });
});

test('a folder nobody can read is one part whatever services are asked, and a guess counts only when there is nothing else', async () => {
  const lost = unread(repoOn(HUB, 'x/lost'));
  const known = unread(repoOn(HUB, 'acme/lib'), { isKnown: true });
  const both = await readParts(readTools({ repos: { github: [...hub('app'), known, lost], gitlab: [lost] } }).tools, plan({ app: [1] }));
  assert.deepEqual(inShort(both), [
    ['app', [1], undefined],
    ['lib', [], known.unread.message],
    ['lost', [], lost.unread.message],
  ]);
  assert.deepEqual(
    both.value.parts.map(({ service }) => service),
    ['github', 'github', null],
  );
  assert.equal(both.failures.length, 2);
  const guess = unread(repoOn(LAB, 'x/maybe'), { isGuess: true });
  const guessed = await readParts(readTools({ repos: { github: hub('app'), gitlab: [guess] } }).tools, plan({ app: [1] }));
  assert.deepEqual(inShort(guessed), [['app', [1], undefined]]);
  assert.deepEqual(await readParts(readTools({ repos: { gitlab: [guess] } }).tools, plan({})), { missing: guess.unread.message, isSignedOut: true });
});

test('no more than sixty rows are given in all, the first in the order of the card, and each part keeps its number', async () => {
  const numbers = (from, count) => Array.from({ length: count }, (_, at) => ({ n: from + at }));
  const answers = { app: numbers(0, 50), lib: numbers(100, 50) };
  const { tools } = readTools({ repos: { github: hub('app', 'lib') } });
  const { value } = await readParts(tools, plan(answers, { order: (a, b) => b.n - a.n }));
  assert.deepEqual(
    value.parts.map(({ items, total }) => [items.length, total]),
    [
      [10, 50],
      [50, 50],
    ],
  );
  assert.equal(value.parts[0].items[0].n, 40);
  assert.deepEqual(
    (await readParts(tools, plan(answers))).value.parts.map(({ items }) => items.length),
    [50, 50],
    'a source with few of them gives them all',
  );
});

test('four are read at a time, those read longest ago first, and given in the order of the project', async () => {
  const names = ['a', 'b', 'c', 'd', 'e', 'f'];
  const last = { parts: names.slice(0, 5).map((name, at) => ({ key: `github.com/acme/${name}`, name, items: [], total: 0, readAt: NOW - at * 1000 })) };
  const begun = [];
  let running = 0;
  let most = 0;
  const { tools } = readTools({ repos: { github: hub(...names) }, last });
  const { value } = await readParts(
    tools,
    plan(
      Object.fromEntries(
        names.map((name) => [
          name,
          async () => {
            begun.push(name);
            most = Math.max(most, ++running);
            await settle();
            running -= 1;
            return { items: [name], total: 1 };
          },
        ]),
      ),
    ),
  );
  assert.deepEqual([begun, most], [['f', 'e', 'd', 'c', 'b', 'a'], 4]);
  assert.deepEqual(
    value.parts.map(({ name }) => name),
    names,
  );
});

test('one that is slow does not hide the others: after eight seconds they are given without it, once', async () => {
  mock.timers.enable({ apis: ['setTimeout'] });
  const { tools, early } = readTools({ repos: { github: hub('app', 'slow', 'later') } });
  const finish = {};
  const wait = (name) => () =>
    new Promise((resolve) => {
      finish[name] = () => resolve({ items: [name], total: 1 });
    });
  const reading = readParts(tools, plan({ app: wait('app'), slow: wait('slow'), later: wait('later') }));
  await settle();
  mock.timers.tick(8000);
  assert.deepEqual(early, [], 'there is nothing to give yet');
  finish.app();
  await settle();
  assert.deepEqual(
    early.map((value) => inShort({ value })),
    [
      [
        ['app', ['app'], undefined],
        ['slow', [], 'It has not answered yet.'],
        ['later', [], 'It has not answered yet.'],
      ],
    ],
  );
  finish.later();
  await settle();
  assert.equal(early.length, 1);
  finish.slow();
  assert.deepEqual(inShort(await reading), [
    ['app', ['app'], undefined],
    ['slow', ['slow'], undefined],
    ['later', ['later'], undefined],
  ]);
});

test('one that never answers ends with its time: 45 seconds for a service, 20 for a folder of this computer, and starts nothing after it', async () => {
  mock.timers.enable({ apis: ['setTimeout'] });
  const { tools, asked } = readTools({ repos: { github: hub('app', 'stuck'), git: local('disk', 'fine') }, answers: { 'get-runs': () => new Promise(() => undefined), late: () => [] } });
  let askLater;
  const stuck = (ask) => {
    askLater = () => ask('late');
    return ask('get-runs');
  };
  const reading = readParts(tools, plan({ app: [1], stuck, disk: () => new Promise(() => undefined), fine: [2] }, { services: ['github', 'git'] }));
  await settle();
  mock.timers.tick(20_000);
  await settle();
  mock.timers.tick(25_000);
  const { value, failures } = await reading;
  assert.deepEqual(inShort({ value }), [
    ['app', [1], undefined],
    ['stuck', [], 'It did not answer within 45 seconds.'],
    ['disk', [], 'It did not answer within 20 seconds.'],
    ['fine', [2], undefined],
  ]);
  assert.equal(failures.length, 2);
  await assert.rejects(askLater(), /did not answer/);
  assert.deepEqual(asked, [['get-runs']]);
});

test("a repository of this computer is watched before it is read, and git's may be read by its checkouts", async () => {
  const log = [];
  const { tools } = readTools({ repos: { git: local('app'), checkout: local('app', 'app-fix'), github: hub('site') } });
  const watching = {
    ...tools,
    watch: async (...args) => {
      log.push(['watch', ...args]);
    },
  };
  const read = async ({ name }, _ask, within) => {
    log.push(['read', name]);
    return within(async () => ({ items: [], total: 0 }));
  };
  await readParts(watching, { none: '', services: { git: { read, signIn: '' }, github: { read, signIn: '' } } });
  assert.deepEqual(log, [
    ['read', 'site'],
    ['watch', 'git', '/w/app'],
    ['read', 'app'],
  ]);
  log.length = 0;
  await readParts(watching, { none: '', services: { git: { read, signIn: '', isByCheckout: true } } });
  assert.deepEqual(
    log.filter(([what]) => what === 'read'),
    [
      ['read', 'app'],
      ['read', 'app-fix'],
    ],
  );
});

test('the rows of a repository go when another remote is chosen for it, and those of the others stay', () => {
  const part = (service, repoPath) => ({ service, repoPath, items: [] });
  const value = { parts: [part('github', '/w/app'), part('gitlab', '/w/app'), part('github', '/w/lib')] };
  assert.deepEqual(withoutRepo(value, 'github', '/w/app'), { parts: [part('gitlab', '/w/app'), part('github', '/w/lib')] });
  assert.equal(withoutRepo({ parts: [part('github', '/w/app')] }, 'github', '/w/app'), null);
  assert.equal(withoutRepo('odd', 'github', '/w/app'), null);
});
