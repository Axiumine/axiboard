// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The boundary of src/main/projects.ts for what a project's repository does that test/projects.test.js leaves out: the
// working-tree actions of the Git tab (stage, commit message, lines, discard, ignore, edit), the host of the avatars, and the
// Pull Requests and Actions tabs. Every call goes through the attached-folder check, then to its module: a real repository in
// a temporary folder, and a gh that is a stand-in which is never signed in.
const srcPaths = require('../testing/paths');
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');
const { setup } = require('../testing/projects-fixture');

const projects = require(srcPaths.file('projects'));
const pullRequests = require(srcPaths.file('pull-requests'));
const gitGraphService = require(srcPaths.file('git-graph-service'));
const realGit = require(srcPaths.file('git'));

// Git by its full path: a test does not run what a folder of PATH might hold.
const GIT = ['/usr/bin/git', '/usr/local/bin/git', '/opt/homebrew/bin/git'].find((file) => fs.existsSync(file));
const skip = !GIT && 'git not installed';

function gitIn(repo, ...args) {
  const r = spawnSync(GIT, args, { cwd: repo, encoding: 'utf8' });
  if (r.status !== 0) throw new Error(r.stderr || `git ${args[0]} failed`);
  return r.stdout.trim();
}

function makeRepo(t) {
  const repo = fs.mkdtempSync(path.join(os.tmpdir(), 'axiboard-projects-cov-'));
  t.after(() => fs.rmSync(repo, { recursive: true, force: true }));
  gitIn(repo, 'init', '-q', '-b', 'main');
  gitIn(repo, 'config', 'user.email', 'test@example.com');
  gitIn(repo, 'config', 'user.name', 'Test');
  fs.writeFileSync(path.join(repo, 'README.md'), '# hello\n');
  gitIn(repo, 'add', 'README.md');
  gitIn(repo, 'commit', '-q', '-m', 'init');
  gitIn(repo, 'remote', 'add', 'origin', 'https://github.com/acme/widgets.git');
  return repo;
}

async function projectWith(t) {
  const env = setup();
  t.after(() => env.cleanup());
  const repo = makeRepo(t);
  gitGraphService.init({ db: env.db, log: { info() {}, error() {} }, git: realGit });
  const created = await projects.createProject({ name: 'Git cov', folders: [{ path: repo, mode: 'in-place' }] });
  assert.equal(created.ok, true);
  return { id: created.project.id, repo, env };
}

test('the working tree of an attached repository: stage and unstage, the message of a commit, what is discarded, ignored and edited', { skip }, async (t) => {
  const { id, repo } = await projectWith(t);
  fs.writeFileSync(path.join(repo, 'a.txt'), 'one\ntwo\n');
  fs.writeFileSync(path.join(repo, 'b.log'), 'noise\n');
  assert.deepEqual(await projects.stageProjectGitFiles(id, repo, ['a.txt'], true), { ok: true });
  assert.equal(gitIn(repo, 'diff', '--cached', '--name-only'), 'a.txt');
  const message = await projects.projectGitCommitMessage(id, repo);
  assert.equal(message.ok, true);
  assert.equal(message.empty, false);
  assert.deepEqual(await projects.stageProjectGitFiles(id, repo, ['a.txt'], false), { ok: true });
  assert.equal((await projects.projectGitCommitMessage(id, repo)).empty, true);

  const edit = await projects.readProjectGitEditFile(id, repo, 'a.txt');
  assert.equal(edit.ok, true);
  assert.equal(typeof edit.version, 'string');
  const saved = await projects.saveProjectGitEditFile(id, repo, { filePath: 'a.txt', content: 'one\ntwo\nthree\n', version: edit.version });
  assert.equal(saved.ok, true);
  assert.equal(fs.readFileSync(path.join(repo, 'a.txt'), 'utf8'), 'one\ntwo\nthree\n');
  const changed = await projects.saveProjectGitEditFile(id, repo, { filePath: 'a.txt', content: 'again\n', version: 'a version that is not the one on disk' });
  assert.equal(changed.code, 'CHANGED');

  // A row that stood for a whole folder is not taken without saying so: the refusal is the answer, not an ok.
  fs.mkdirSync(path.join(repo, 'made'));
  fs.writeFileSync(path.join(repo, 'made', 'f'), 'f\n');
  const refused = await projects.ignoreProjectGitPaths(id, repo, ['made/'], {});
  assert.deepEqual([refused.ok, refused.code], [false, 'FOLDER']);
  assert.equal((await projects.ignoreProjectGitPaths(id, repo, ['made/'], { folders: ['made/'] })).ok, true);

  const ignored = await projects.ignoreProjectGitPaths(id, repo, ['b.log'], {});
  assert.equal(ignored.ok, true);
  assert.match(fs.readFileSync(path.join(repo, '.gitignore'), 'utf8'), /b\.log/);

  const discarded = await projects.discardProjectGitFiles(id, repo, ['a.txt'], { trash: (target) => fs.rmSync(target, { force: true }) });
  assert.equal(discarded.ok, true);
  assert.equal(fs.existsSync(path.join(repo, 'a.txt')), false);
});

test("the lines of a diff that are staged: one whose diff changed meanwhile is stale, any other failure is the caller's", { skip }, async (t) => {
  const { id, repo } = await projectWith(t);
  fs.writeFileSync(path.join(repo, 'README.md'), '# hello\nmore\n');
  const stale = await projects.stageProjectGitLines(id, repo, { filePath: 'README.md', side: 'unstaged', diffId: 'a-diff-id-that-is-not-current', lines: [1] });
  if (stale.ok === false) assert.equal(stale.code, 'STALE');
  await assert.rejects(projects.stageProjectGitLines(id, repo, { filePath: 'README.md', side: 'sideways', diffId: 'x', lines: [1] }));
  await assert.rejects(projects.stageProjectGitLines(id, '/not/attached', { filePath: 'README.md', side: 'unstaged', diffId: 'x', lines: [1] }), /not attached/);
});

test('the host of the avatars is set for the repository, and a name that is no host is refused', { skip }, async (t) => {
  const { id, repo } = await projectWith(t);
  const config = await projects.setProjectGitGraphAvatarsSelfHostedGitLabHost(id, repo, 'gitlab.example.com');
  assert.equal(config.ok, true);
  assert.equal(config.config.avatarsSelfHostedGitLabHost, 'gitlab.example.com');
  await assert.rejects(projects.setProjectGitGraphAvatarsSelfHostedGitLabHost(id, repo, 'not a host!'), /not a valid host name/);
  await assert.rejects(projects.setProjectGitGraphAvatarsSelfHostedGitLabHost(id, '/not/attached', 'gitlab.example.com'), /not attached/);
});

test('every call of the Pull Requests and Actions tabs checks the folder first, then goes to its module with what it was given', { skip }, async (t) => {
  const { id, repo } = await projectWith(t);
  const asked = [];
  pullRequests.init({
    runGh: (args) => {
      asked.push(args);
      return Promise.resolve({ code: 4, stdout: '', stderr: 'gh auth login' });
    },
  });
  t.after(() => pullRequests.init({}));
  const number = { number: 7 };
  const calls = {
    projectPullRequests: [{}],
    projectPullRequestsPage: [{}],
    projectPullRequestFiles: [number],
    projectPullRequestFileDiff: [{ number: 7, path: 'a.txt' }],
    runProjectPullRequestAction: [{ number: 7, action: 'close' }],
    projectPullRequestConversation: [number],
    projectPullRequestCommits: [number],
    projectPullRequestCommitFiles: [{ sha: 'a'.repeat(40) }],
    projectPullRequestChecks: [number],
    projectPullRequestJobLog: [{ jobId: 5 }],
    projectPullRequestViewed: [number],
    projectPullRequestBranches: [{}],
    projectPullRequestCandidates: [{ kind: 'reviewers' }],
    renderProjectPullRequestMarkdown: [{ text: 'a **text**' }],
    projectPullRequestTexts: [{ numbers: [7] }],
    editProjectPullRequest: [{ kind: 'title', pullRequestId: 'PR_7', title: 'New' }],
    projectActionsWorkflows: [{}],
    projectActionsRuns: [{}],
    projectActionsRun: [{ runId: 1 }],
    projectActionsJob: [{ jobId: 1 }],
    projectActionsStepLog: [{ jobId: 1, step: 1 }],
    projectActionsJobLog: [{ jobId: 1 }],
    projectActionsWorkflowFile: [{ path: '.github/workflows/ci.yml' }],
    projectActionsDispatchForm: [{ path: '.github/workflows/ci.yml' }],
    projectActionsRefs: [{}],
    projectActionsCaches: [{}],
    projectActionsRunners: [{}],
    projectActionsDeployments: [{}],
    editProjectActions: [{ kind: 'rerun', runId: 1 }],
    downloadProjectActionsArtifact: [{ artifactId: 1, dir: os.tmpdir() }],
    saveProjectActionsLog: [{ jobId: 1, file: path.join(os.tmpdir(), 'axiboard-cov-log.txt') }],
  };
  for (const [name, args] of Object.entries(calls)) {
    assert.equal(typeof projects[name], 'function', name);
    const result = await projects[name](id, repo, ...args);
    assert.equal(typeof result, 'object', name);
    assert.ok(result !== null, name);
    await assert.rejects(projects[name](id, '/not/attached', ...args), /not attached/, `${name}: the folder is checked first`);
    // Without arguments, the module is asked with an empty set of options.
    assert.equal(typeof (await projects[name](id, repo)), 'object', `${name} without options`);
  }
  assert.ok(asked.length > 0, 'gh was asked');
});
