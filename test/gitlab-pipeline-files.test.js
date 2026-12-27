// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// src/main/gitlab/pipeline-files.ts: the CI configuration of a project at a ref with GitLab's lint of it, and the
// run form's branches, tags and declared variables.
const srcPaths = require('../testing/paths');
const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const fake = require('../testing/gitlab-fake');

const files = require(srcPaths.file('src/main/gitlab/pipeline-files'));
after(() => fake.uninstall());

const YAML = `stages: [build]
variables:
  DEPLOY_ENV:
    value: staging
    description: Where to deploy
    options: [staging, production]
  PLAIN: "yes"
  EMPTY:
  COUNT: 3
  PICK:
    options: [a, b]
build:
  script: [make]
`;
const file = (text) => fake.json({ file_name: '.gitlab-ci.yml', file_path: '.gitlab-ci.yml', size: text.length, encoding: 'base64', content: Buffer.from(text).toString('base64'), ref: 'main' });
const LINT = {
  valid: true,
  errors: [],
  warnings: ['jobs:build may allow multiple pipelines to run for a single action'],
  includes: [
    { type: 'local', location: 'ci/extra.yml', blob: 'x', raw: 'y' },
    { type: 'remote', location: '' },
  ],
  merged_yaml: 'build:\n  script:\n  - make\n',
};

function gitlab(overrides = {}, project = { default_branch: 'main', ci_config_path: '' }) {
  return fake.install((endpoint) => {
    for (const [prefix, reply] of Object.entries(overrides)) if (endpoint.startsWith(prefix)) return reply;
    if (endpoint === '') return fake.json(project);
    if (endpoint.startsWith('/repository/files/.gitlab-ci.yml?ref=')) return file(YAML);
    if (endpoint.startsWith('/ci/lint')) return fake.json(LINT);
    if (endpoint.startsWith('/repository/branches')) return fake.json([{ name: 'main' }, { name: 'feature/x' }, {}]);
    if (endpoint.startsWith('/repository/tags')) return fake.json([{ name: 'v1.0.0' }]);
    return null;
  });
}

test('the CI file at the default branch comes with the lint of it', async () => {
  const calls = gitlab();
  const result = await files.ciFile('/code/widgets', {});
  assert.deepEqual([result.ok, result.path, result.ref, result.defaultBranch, result.text, result.note], [true, '.gitlab-ci.yml', 'main', 'main', YAML, null]);
  assert.deepEqual(result.lint, { valid: true, errors: [], warnings: ['jobs:build may allow multiple pipelines to run for a single action'], includes: [{ type: 'local', location: 'ci/extra.yml' }], mergedYaml: LINT.merged_yaml });
  assert.equal(result.lintError, null);
  const endpoints = calls.filter((c) => c.args[0] === 'api').map((c) => c.args[1]);
  assert.ok(endpoints.includes('projects/acme%2Fwidgets/repository/files/.gitlab-ci.yml?ref=main'));
  assert.ok(endpoints.includes('projects/acme%2Fwidgets/ci/lint?content_ref=main&dry_run=false'));
});

test('a ref asked for is the one read; one that is not a ref is refused', async () => {
  const calls = gitlab();
  assert.equal((await files.ciFile('/code/widgets', { ref: 'feature/x' })).ref, 'feature/x');
  assert.ok(calls.some((c) => c.args[1] === 'projects/acme%2Fwidgets/repository/files/.gitlab-ci.yml?ref=feature%2Fx'));
  assert.deepEqual(await files.ciFile('/code/widgets', { ref: '--evil' }), { error: 'Not a branch, tag or commit', code: 'bad-request' });
  assert.equal((await files.runForm('/code/widgets', { ref: 'a b' })).code, 'bad-request');
});

test('a configuration kept elsewhere, a file that is not there, a file too large and a lint that fails are said in words', async () => {
  gitlab({}, { default_branch: 'main', ci_config_path: 'ci/main.yml@acme/shared' });
  const elsewhere = await files.ciFile('/code/widgets');
  assert.deepEqual([elsewhere.text, elsewhere.note, elsewhere.path], [null, 'The configuration is kept elsewhere (ci/main.yml@acme/shared): open it on GitLab.', 'ci/main.yml@acme/shared']);
  gitlab({ '/repository/files/': fake.failure(404, '404 File Not Found'), '/ci/lint': fake.failure(403, '403 Forbidden') }, { default_branch: 'dev', ci_config_path: '.gitlab-ci.yml' });
  const missing = await files.ciFile('/code/widgets');
  assert.deepEqual([missing.ref, missing.text, missing.note, missing.lint, missing.lintError.startsWith('GitLab does not let this account')], ['dev', null, 'There is no .gitlab-ci.yml at dev.', null, true]);
  gitlab({ '/repository/files/': fake.failure(403, '403 Forbidden') });
  assert.equal((await files.ciFile('/code/widgets')).note.startsWith('GitLab does not let'), true);
  gitlab({ '/repository/files/': fake.json({ size: 2 * 1024 * 1024, content: '', encoding: 'base64' }) });
  assert.equal((await files.ciFile('/code/widgets')).note, 'The file is larger than the app reads.');
  gitlab({ '/repository/files/': fake.json({ content: 'plain text', encoding: 'text' }), '/ci/lint': fake.json({ valid: false, errors: [{ message: 'jobs config should contain at least one visible job' }, 'bad'], merged_yaml: 'x'.repeat(1024 * 1024 + 1) }) });
  const odd = await files.ciFile('/code/widgets');
  assert.deepEqual([odd.text, odd.lint.valid, odd.lint.errors, odd.lint.mergedYaml, odd.lint.warnings, odd.lint.includes], ['plain text', false, ['jobs config should contain at least one visible job', 'bad'], null, [], []]);
  for (const bad of ['../x.yml', '/etc/passwd', 'a b.yml']) {
    gitlab({}, { default_branch: 'main', ci_config_path: bad });
    assert.equal((await files.ciFile('/code/widgets')).text, null, bad);
  }
  gitlab({}, {});
  assert.deepEqual([(await files.ciFile('/code/widgets')).path, (await files.ciFile('/code/widgets')).defaultBranch], ['.gitlab-ci.yml', 'main'], 'a project without settings has the usual ones');
});

test('a project GitLab does not know, or a folder without a GitLab remote, is a failure', async () => {
  fake.install(() => fake.failure(404, '404 Project Not Found'));
  assert.equal((await files.ciFile('/code/widgets')).code, 'not-found');
  assert.equal((await files.runForm('/code/widgets')).code, 'not-found');
  fake.install(() => null, { remotes: [] });
  assert.equal((await files.ciFile('/code/widgets')).code, 'no-remote');
  assert.equal((await files.runForm('/code/widgets')).code, 'no-remote');
});

test('the run form lists the branches and tags that match, and the variables the file declares', async () => {
  const calls = gitlab();
  const form = await files.runForm('/code/widgets', { query: 'fe' });
  assert.deepEqual([form.ok, form.defaultBranch, form.branches, form.tags, form.ref], [true, 'main', ['main', 'feature/x'], ['v1.0.0'], 'main']);
  assert.deepEqual(form.variables, [
    { key: 'DEPLOY_ENV', value: 'staging', description: 'Where to deploy', options: ['staging', 'production'] },
    { key: 'PLAIN', value: 'yes', description: '', options: [] },
    { key: 'EMPTY', value: '', description: '', options: [] },
    { key: 'COUNT', value: '3', description: '', options: [] },
    { key: 'PICK', value: 'a', description: '', options: ['a', 'b'] },
  ]);
  assert.ok(calls.some((c) => c.args[1] === 'projects/acme%2Fwidgets/repository/branches?per_page=30&search=fe'));
  await files.runForm('/code/widgets', { query: 5, ref: 'v1.0.0' });
  assert.ok(calls.some((c) => c.args[1] === 'projects/acme%2Fwidgets/repository/files/.gitlab-ci.yml?ref=v1.0.0'));
});

test('a run form still opens when GitLab will not list refs or the file cannot be read', async () => {
  gitlab({ '/repository/branches': fake.failure(403, '403'), '/repository/tags': fake.failure(403, '403'), '/repository/files/': fake.failure(404, '404') });
  assert.deepEqual(await files.runForm('/code/widgets', {}), { ok: true, defaultBranch: 'main', branches: [], tags: [], ref: 'main', variables: [] });
  assert.deepEqual(files.declaredVariables('{ not: yaml: ['), []);
  assert.deepEqual(files.declaredVariables('build:\n  script: [x]\n'), []);
  assert.deepEqual(files.declaredVariables('variables:\n  A: { value: 5 }\n  B: { value: null }\n  C: { description: only }\n'), [
    { key: 'A', value: '5', description: '', options: [] },
    { key: 'B', value: '', description: '', options: [] },
    { key: 'C', value: '', description: 'only', options: [] },
  ]);
});
