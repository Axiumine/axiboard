// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The repositories of a project for its Overview (src/main/overview/repos.ts), in real folders under git: each once, on the
// service its remotes name, by the remote the user chose, kept a minute; and one that cannot be read, which never looks like
// a folder without any. glab is a stand-in; the folders of Mercurial have only the files the app looks at.
const { test, before, after, afterEach, mock } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const paths = require('../testing/paths');

const glab = require(paths.file('src/main/gitlab/glab'));
const { glabWord } = require(paths.file('src/main/repo-forges'));
const { createRepos, foldersOf, GIT_MISSING } = require(paths.file('src/main/overview/repos'));

const kept = { PATH: process.env.PATH, GIT_CONFIG_GLOBAL: process.env.GIT_CONFIG_GLOBAL, GIT_CONFIG_NOSYSTEM: process.env.GIT_CONFIG_NOSYSTEM };
let box;
before(() => {
  box = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'overview-repos-')));
  Object.assign(process.env, { GIT_CONFIG_GLOBAL: path.join(box, 'gitconfig'), GIT_CONFIG_NOSYSTEM: '1' });
  fs.writeFileSync(path.join(box, 'gitconfig'), '');
});
afterEach(() => {
  mock.timers.reset();
  process.env.PATH = kept.PATH;
});
after(() => {
  glab.init({});
  for (const [name, value] of Object.entries(kept)) {
    if (value === undefined) delete process.env[name];
    else process.env[name] = value;
  }
  fs.rmSync(box, { recursive: true, force: true });
});

// eslint-disable-next-line sonarjs/no-os-command-from-path -- the tests run the git on PATH, in temporary repositories
const git = (dir, ...args) => execFileSync('git', ['-C', dir, ...args], { stdio: ['ignore', 'pipe', 'pipe'], encoding: 'utf8' });

let places = 0;
/** A new folder for a test, and what makes a repository in it. */
function place() {
  const dir = path.join(box, `t${++places}`);
  fs.mkdirSync(dir);
  const folder = (name) => {
    const made = path.join(dir, name);
    fs.mkdirSync(made, { recursive: true });
    return made;
  };
  const repo = (name, remotes = {}) => {
    const made = folder(name);
    git(made, 'init', '-q');
    for (const [remote, url] of Object.entries(remotes)) git(made, 'remote', 'add', remote, url);
    return made;
  };
  /** A second checkout of a repository, which must have a commit. */
  const worktree = (of, name) => {
    git(of, '-c', 'user.name=Ann', '-c', 'user.email=ann@example.com', '-c', 'commit.gpgsign=false', 'commit', '-q', '--allow-empty', '-m', 'first');
    git(of, 'worktree', 'add', '-q', '-b', name, path.join(dir, name));
    return path.join(dir, name);
  };
  return { dir, folder, repo, worktree };
}

/** The finder of a project with a clock of its own; `choices` are the remotes the user chose. */
function finder(project, choices = []) {
  const clock = { now: 1_000_000 };
  const repos = createRepos({ now: () => clock.now, chosenRemotes: () => choices });
  return { clock, choices, project, find: (service) => repos({ id: 'p1', name: 'App', ...project }, service) };
}
const inShort = (repos) => repos.map(({ path: folder, name, on }) => [path.basename(folder), name, on.slug]);

test('a clone, its worktree and a second clone are one repository, by its main checkout; each checkout is one when asked so', async () => {
  const { repo, worktree, folder } = place();
  const url = 'git@github.com:Acme/App.git';
  const app = repo('app', { origin: url });
  const fix = worktree(app, 'app-fix');
  const copy = repo('app-copy', { origin: 'https://github.com/acme/app' });
  const { find } = finder({ root: folder('notes'), folders: [fix, app, copy] });
  assert.deepEqual(await find('git'), [
    { path: app, name: 'app', key: path.join(app, '.git') },
    { path: copy, name: 'app-copy', key: path.join(copy, '.git') },
  ]);
  assert.deepEqual(await find('github'), [{ path: app, name: 'App', key: 'github.com/acme/app', on: { host: 'github.com', slug: 'Acme/App', remote: 'origin' } }]);
  assert.deepEqual(await find('gitlab'), []);
  assert.deepEqual(
    (await find('checkout')).map(({ path: one, name, key }) => [one, name, key]),
    [
      [fix, 'app-fix', fix],
      [app, 'app', app],
      [copy, 'app-copy', copy],
    ],
  );
});

test('two folders inside one repository are one, and two repositories of one name have their whole names', async () => {
  const { dir, repo, folder } = place();
  const mono = repo('mono', { origin: 'git@github.com:acme/site.git' });
  const [web, api] = ['mono/web', 'mono/api'].map(folder);
  const other = repo('other/mono', { origin: 'https://gitlab.com/group/tools/site.git', github: 'git@github.com:me/site.git' });
  const { find } = finder({ root: folder('notes'), folders: [web, api, other] });
  assert.deepEqual(
    (await find('git')).map(({ path: one, name }) => [one, name]),
    [
      [web, mono],
      [other, path.join(dir, 'other/mono')],
    ],
  );
  assert.deepEqual(
    (await find('github')).map(({ name }) => name),
    ['acme/site', 'me/site'],
  );
  assert.deepEqual(
    (await find('gitlab')).map(({ name, on }) => [name, on]),
    [['site', { host: 'gitlab.com', slug: 'group/tools/site', remote: 'origin' }]],
  );
});

test("the project's folder counts only with a repository of its own; attached too, it is told by that path and first", async () => {
  const { dir, repo, folder } = place();
  repo('outer');
  const inside = folder('outer/project');
  assert.deepEqual(await finder({ root: inside, folders: [] }).find('git'), [], "the repository around it is not the project's");
  assert.deepEqual(
    (await finder({ root: inside, folders: [inside] }).find('git')).map(({ path: one }) => one),
    [inside],
  );
  const root = repo('root');
  const lib = repo('lib');
  const link = path.join(dir, 'link');
  fs.symlinkSync(root, link);
  assert.deepEqual(
    (await finder({ root, folders: [lib, link] }).find('git')).map(({ path: one }) => one),
    [link, lib],
  );
  assert.deepEqual(
    (await finder({ root, folders: [lib] }).find('git')).map(({ path: one }) => one),
    [root, lib],
  );
  assert.notEqual(foldersOf({ root, folders: [lib] }), foldersOf({ root, folders: [] }));
});

test('the repository on the service is that of the remote the user chose, and a remote marked for another repository is not named', async () => {
  const { repo, folder } = place();
  const fork = repo('fork', { origin: 'git@github.com:me/app.git', upstream: 'git@github.com:acme/app.git', lab: 'git@gitlab.com:me/app.git', team: 'git@gitlab.com:team/app.git' });
  const { find, choices, clock } = finder({ root: folder('notes'), folders: [fork] });
  assert.deepEqual([(await find('github'))[0].on.slug, (await find('gitlab'))[0].on.slug], ['me/app', 'me/app']);
  choices.push({ projectId: 'p1', service: 'github', path: fork, remote: 'upstream' }, { projectId: 'p1', service: 'gitlab', path: fork, remote: 'team' }, { projectId: 'p1', service: 'github', path: '/elsewhere', remote: 'lab' });
  assert.deepEqual([(await find('github'))[0].on, (await find('gitlab'))[0].on.slug], [{ host: 'github.com', slug: 'acme/app', remote: 'upstream' }, 'team/app'], 'a choice counts at once');
  choices.length = 0;
  git(fork, 'config', 'remote.upstream.gh-resolved', 'acme/mirror');
  clock.now += 60_000;
  assert.deepEqual((await find('github'))[0].on, { host: 'github.com', slug: 'acme/mirror' }, 'gh repo set-default: the name of the remote would give another one');
});

test('a bare repository is on the service of its remote, and one inside another (a submodule) goes by its own folder', async () => {
  const { repo, folder } = place();
  const bare = folder('mirror.git');
  git(bare, 'init', '-q', '--bare');
  git(bare, 'remote', 'add', 'origin', 'git@github.com:acme/mirror.git');
  const outer = repo('outer', { origin: 'git@gitlab.com:group/outer.git', disk: '/srv/git/outer.git' });
  const sub = folder('outer/part');
  git(sub, 'init', '-q');
  fs.mkdirSync(path.join(outer, '.git', 'modules'));
  fs.renameSync(path.join(sub, '.git'), path.join(outer, '.git', 'modules', 'part'));
  fs.writeFileSync(path.join(sub, '.git'), 'gitdir: ../.git/modules/part\n');
  const { find } = finder({ root: folder('notes'), folders: [bare, outer, sub] });
  assert.deepEqual(inShort(await find('github')), [['mirror.git', 'mirror', 'acme/mirror']]);
  assert.deepEqual(inShort(await find('gitlab')), [['outer', 'outer', 'group/outer']]);
  assert.deepEqual(
    (await find('git')).map(({ name, key }) => [name, key]),
    [
      ['outer', path.join(outer, '.git')],
      ['part', path.join(outer, '.git', 'modules', 'part')],
    ],
  );
});

test('what was found holds a minute while the folders are the same, and none found is looked for again', async () => {
  const { repo, folder } = place();
  const app = repo('app', { origin: 'git@github.com:acme/app.git' });
  const empty = folder('empty');
  const made = finder({ root: folder('notes'), folders: [app] });
  const slugs = async () => (await made.find('github')).map(({ on }) => on.slug);
  assert.deepEqual(await slugs(), ['acme/app']);
  git(app, 'remote', 'set-url', 'origin', 'git@github.com:acme/moved.git');
  made.clock.now += 59_999;
  assert.deepEqual(await slugs(), ['acme/app']);
  made.clock.now += 1;
  assert.deepEqual(await slugs(), ['acme/moved']);
  git(app, 'remote', 'set-url', 'origin', 'git@github.com:acme/again.git');
  made.project.folders = [app, empty];
  assert.deepEqual(await slugs(), ['acme/again'], 'the folders changed');
  git(app, 'remote', 'set-url', 'origin', 'git@github.com:acme/back.git');
  made.clock.now -= 3_600_000;
  assert.deepEqual(await slugs(), ['acme/back'], 'the clock went back');
  const none = finder({ root: empty, folders: [] });
  assert.deepEqual(await none.find('git'), []);
  git(empty, 'init', '-q');
  assert.equal((await none.find('git')).length, 1);
});

test('a folder that is gone keeps the repository it had, marked, and is looked at again after five seconds', async () => {
  const { dir, repo, folder } = place();
  const app = repo('app', { origin: 'git@github.com:acme/app.git' });
  const lib = repo('lib', { origin: 'git@github.com:acme/lib.git' });
  const { find, clock } = finder({ root: folder('notes'), folders: [app, lib] });
  await find('github');
  fs.renameSync(app, path.join(dir, 'away'));
  clock.now += 60_000;
  const [lost, there] = await find('github');
  assert.deepEqual(lost.unread, { message: 'The folder app is not there.', isKnown: true });
  assert.deepEqual([lost.key, lost.name, there.unread], ['github.com/acme/app', 'app', undefined]);
  fs.renameSync(path.join(dir, 'away'), app);
  git(lib, 'remote', 'set-url', 'origin', 'git@github.com:acme/other.git');
  clock.now += 4999;
  assert.ok((await find('github'))[0].unread, 'the sources that are read together look at it once');
  clock.now += 1;
  assert.deepEqual(
    inShort(await find('github')),
    [
      ['app', 'app', 'acme/app'],
      ['lib', 'lib', 'acme/lib'],
    ],
    'only that one is looked at again',
  );
  // One that never was read is told by its folder, to who asks for either service.
  const never = finder({ root: folder('notes'), folders: [path.join(dir, 'nowhere')] });
  for (const service of ['github', 'gitlab', 'git', 'checkout']) {
    assert.deepEqual(
      (await never.find(service)).map(({ name, unread }) => [name, unread]),
      [['nowhere', { message: 'The folder nowhere is not there.', isKnown: false }]],
      service,
    );
  }
});

test('of two folders of one repository the one that can be read counts, whichever comes first', async () => {
  const { dir, repo, folder } = place();
  const url = { origin: 'git@github.com:acme/app.git' };
  const [first, second] = [repo('first', url), repo('second', url)];
  const { find, clock } = finder({ root: folder('notes'), folders: [first, second] });
  assert.deepEqual(inShort(await find('github')), [['first', 'app', 'acme/app']]);
  fs.renameSync(first, path.join(dir, 'away'));
  clock.now += 60_000;
  assert.deepEqual(
    (await find('github')).map(({ path: one, unread }) => [one, unread]),
    [[second, undefined]],
  );
});

test('a repository that was there once and is no longer is gone, not lost', async () => {
  const { repo, folder } = place();
  const app = repo('app', { origin: 'git@github.com:acme/app.git' });
  const { find, clock } = finder({ root: folder('notes'), folders: [app] });
  assert.equal((await find('github')).length, 1);
  fs.rmSync(path.join(app, '.git'), { recursive: true });
  clock.now += 60_000;
  assert.deepEqual(await find('github'), []);
});

test('a folder that git cannot read, or a computer without git, is an error and not a folder without a repository', async () => {
  const { repo, folder } = place();
  const broken = repo('broken');
  fs.rmSync(path.join(broken, '.git', 'HEAD'));
  const bare = folder('bare.git');
  git(bare, 'init', '-q', '--bare');
  const made = finder({ root: folder('notes'), folders: [broken, bare] });
  const odd = folder('odd');
  fs.writeFileSync(path.join(odd, '.git'), 'nothing git knows');
  assert.deepEqual(
    (await finder({ root: odd, folders: [] }).find('git')).map(({ unread }) => unread.message),
    ['Git could not read the folder odd.'],
  );
  for (const service of ['git', 'github'])
    assert.deepEqual(
      (await made.find(service)).map(({ unread }) => unread?.message),
      ['Git could not read the folder broken.'],
      service,
    );
  assert.deepEqual(await finder({ root: bare, folders: [] }).find('git'), []);
  const app = repo('app');
  process.env.PATH = path.join(box, 'no-git-here');
  for (const service of ['git', 'github'])
    assert.deepEqual(
      (await finder({ root: app, folders: [] }).find(service)).map(({ unread }) => unread.message),
      [GIT_MISSING],
      service,
    );
});

/** What glab says of its servers: signed in to these, set up for those; or an error. */
async function glabSays({ hosts = [], out = [], fails = false }) {
  const list = [...hosts.map((host) => ({ host, state: 'success', token_source: 'keyring' })), ...out.map((host) => ({ host, state: 'failed', error: 'no token' }))];
  glab.init({ runGlab: async () => (fails ? { stdout: '', stderr: 'glab: boom', code: 1 } : { stdout: JSON.stringify({ hosts: list }), stderr: '', code: 0 }) });
  await glabWord({ fresh: true });
}

test("a server that only glab can tell to be GitLab's: signed in, signed out, and while glab does not say", async () => {
  const { repo, folder } = place();
  const own = repo('own', { origin: 'git@code.example.com:team/app.git', github: 'git@github.com:acme/app.git' });
  const project = { root: folder('notes'), folders: [own] };
  await glabSays({ fails: true });
  const silent = finder(project);
  assert.deepEqual(
    (await silent.find('gitlab')).map(({ name, unread }) => [name, unread]),
    [['own', { message: 'glab did not say whether code.example.com is a GitLab server.', isKnown: false, isGuess: true }]],
  );
  assert.deepEqual(inShort(await silent.find('github')), [['own', 'app', 'acme/app']], 'what is on GitHub is known all the same');
  await glabSays({ hosts: ['code.example.com'] });
  const signedIn = finder(project);
  assert.deepEqual(inShort(await signedIn.find('gitlab')), [['own', 'app', 'team/app']]);
  await glabSays({ out: ['code.example.com'] });
  assert.deepEqual(
    (await finder(project).find('gitlab')).map(({ unread }) => unread),
    [{ message: 'glab is not signed in to code.example.com.', isKnown: false }],
  );
  signedIn.clock.now += 60_000;
  assert.deepEqual(
    (await signedIn.find('gitlab')).map(({ name, unread }) => [name, unread.isKnown]),
    [['app', true]],
    'what it had before is told by its name',
  );
  await glabSays({ hosts: ['gitlab.example.com'] });
  assert.equal((await finder(project).find('gitlab')).length, 1, "one that glab named once is GitLab's all the same");
  const bucket = repo('bucket', { origin: 'git@bucket.example.org:team/app.git' });
  assert.deepEqual(await finder({ root: project.root, folders: [bucket] }).find('gitlab'), [], 'glab does not know it: it is no GitLab');
});

test('a remote that goes away while glab is asked is an error, and one that went is gone though glab does not say', async () => {
  const { repo, folder } = place();
  const own = repo('own', { origin: 'git@late.example.com:team/app.git', hub: 'git@github.com:acme/app.git' });
  const lab = repo('lab', { origin: 'git@later.example.com:team/lab.git', com: 'git@gitlab.com:team/lab.git' });
  const project = { root: folder('notes'), folders: [own, lab] };
  await glabSays({});
  const first = finder(project);
  assert.deepEqual(inShort(await first.find('github')), [['own', 'app', 'acme/app']]);
  await glabSays({ fails: true });
  const away = finder(project);
  mock.timers.enable({ apis: ['Date'], now: Date.now() + 120_000 }); // so long that glab is asked again, in the middle of the look
  glab.init({
    runGlab: async () => {
      git(own, 'remote', 'remove', 'hub');
      git(lab, 'remote', 'remove', 'com');
      return { stdout: '', stderr: 'glab: boom', code: 1 };
    },
  });
  assert.deepEqual(
    (await away.find('github')).map(({ name, unread }) => [name, unread.message]),
    [
      ['own', 'Git could not read the folder own.'],
      ['lab', 'Git could not read the folder lab.'],
    ],
  );
  first.clock.now += 60_000;
  assert.deepEqual(await first.find('github'), []);
});

test('an error while it looks is not remembered', async () => {
  const { repo, folder } = place();
  const project = { root: folder('notes'), folders: [repo('app', { origin: 'git@github.com:acme/app.git' })] };
  const answers = [
    () => [],
    () => {
      throw new Error('The database is busy');
    },
  ];
  const repos = createRepos({ now: () => 1_000_000, chosenRemotes: () => answers.shift()?.() ?? [] });
  await assert.rejects(repos({ id: 'p1', ...project }, 'github'), /The database is busy/);
  assert.deepEqual(inShort(await repos({ id: 'p1', ...project }, 'github')), [['app', 'app', 'acme/app']]);
});

test('the repositories of Mercurial: the folder itself or those inside it, and a share by its source', async () => {
  const { folder } = place();
  const hg = (name) => {
    folder(`${name}/.hg/store`);
    return folder(name);
  };
  const code = folder('code');
  const [one, two] = ['code/one', 'code/two'].map(hg);
  const share = folder('share');
  folder('share/.hg');
  fs.writeFileSync(path.join(share, '.hg', 'sharedpath'), path.join(one, '.hg'));
  const { find } = finder({ root: folder('notes'), folders: [share, code, folder('share/inside')] });
  assert.deepEqual(
    (await find('hg')).map(({ path: dir, name, key }) => [dir, name, key]),
    [
      [one, 'one', one],
      [two, 'two', two],
    ],
  );
  const root = hg('root');
  assert.deepEqual(
    (await finder({ root, folders: [root] }).find('hg')).map(({ path: dir }) => dir),
    [root],
  );
  assert.deepEqual(
    (await finder({ root, folders: [] }).find('hg')).map(({ path: dir }) => dir),
    [root],
  );
  // None found is remembered: to search all that the folders hold stops the app for a moment.
  const empty = folder('empty');
  const none = finder({ root: folder('notes'), folders: [empty] });
  assert.deepEqual(await none.find('hg'), []);
  hg('empty/late');
  assert.deepEqual(await none.find('hg'), []);
  none.clock.now += 60_000;
  assert.equal((await none.find('hg')).length, 1);
});

test('a repository of Mercurial inside a folder that is there no more is gone, and one that cannot be opened is lost', { skip: process.getuid?.() === 0 }, async () => {
  const { folder } = place();
  const code = folder('code');
  for (const name of ['one', 'two']) folder(`code/${name}/.hg/store`);
  const { find, clock } = finder({ root: folder('notes'), folders: [code] });
  assert.equal((await find('hg')).length, 2);
  fs.rmSync(path.join(code, 'one'), { recursive: true });
  fs.chmodSync(path.join(code, 'two'), 0o000);
  clock.now += 60_000;
  const left = await find('hg');
  fs.chmodSync(path.join(code, 'two'), 0o700);
  assert.deepEqual(
    left.map(({ name, unread }) => [name, unread?.isKnown]),
    [['two', true]],
  );
});
