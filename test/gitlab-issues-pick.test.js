// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// src/main/gitlab/issues-pick.ts: what the filters and the sidebar pick from, and the issue templates of a project.
const srcPaths = require('../testing/paths');
const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const kit = require('../testing/gitlab-issues-fake');

const pick = require(srcPaths.file('src/main/gitlab/issues-pick'));
after(kit.tearDown);

const b64 = (text) => Buffer.from(text, 'utf8').toString('base64');
const file = (text, extra = {}) => kit.answer({ file_name: 'x.md', encoding: 'base64', size: text.length, ref: 'HEAD', content: b64(text), ...extra });

test('labels come with their colours and scope, from the project and its groups', async () => {
  const calls = kit.setUp([
    [
      'GET /labels?',
      kit.answer(
        [
          { id: 1, name: 'type::bug', color: '#d9534f', text_color: '#fff', description: 'A bug' },
          { id: 2, name: 'ops', color: '#111111' },
        ],
        { 'X-Total': '2' },
      ),
    ],
  ]);
  const result = await pick.candidates(kit.DIR, { kind: 'labels', query: ' bug ' });
  assert.equal(calls[0].endpoint, '/labels?per_page=100&include_ancestor_groups=true&search=bug');
  assert.deepEqual(result, {
    ok: true,
    kind: 'labels',
    totalCount: 2,
    items: [
      { id: 'type::bug', name: 'type::bug', color: 'd9534f', textColor: 'fff', description: 'A bug', scoped: true },
      { id: 'ops', name: 'ops', color: '111111', textColor: '', description: '', scoped: false },
    ],
  });
});

test('people come as the project lists them, and milestones as the active ones with their due dates', async () => {
  const calls = kit.setUp([
    ['GET /users?', kit.answer([kit.USER('ann', 10)])],
    [
      'GET /milestones?',
      kit.answer(
        [
          { id: 5, iid: 2, title: '19.8', description: 'Eighth', due_date: '2027-01-15', state: 'active' },
          { id: 6, title: '' },
        ],
        { 'X-Total': '2' },
      ),
    ],
  ]);
  const people = await pick.candidates(kit.DIR, { kind: 'users' });
  assert.equal(calls[0].endpoint, '/users?per_page=100');
  assert.deepEqual(people.items, [{ id: '10', login: 'ann', name: 'ANN', avatar: 'https://gitlab.com/uploads/-/system/user/avatar/10/avatar.png' }]);
  assert.equal(people.totalCount, 1, 'a count the headers do not give is the size of the page');
  const milestones = await pick.candidates(kit.DIR, { kind: 'milestones', query: null });
  assert.equal(calls[1].endpoint, '/milestones?state=active&per_page=100&include_ancestors=true');
  assert.deepEqual(milestones.items, [{ id: '5', number: 2, title: '19.8', dueOn: '2027-01-15', state: 'active', description: 'Eighth' }]);
});

test('a kind that is not offered, a bad search, a refusal and a folder without a project are said in words', async () => {
  const calls = kit.setUp([['GET /users?', kit.refusal(403, '403 Forbidden')]]);
  assert.deepEqual(await pick.candidates(kit.DIR, { kind: 'epics' }), { error: 'Only labels, users and milestones are offered', code: 'bad-request' });
  assert.deepEqual(await pick.candidates(kit.DIR, { kind: 'labels', query: 'a\nb' }), { error: 'Not a search', code: 'bad-request' });
  assert.deepEqual(await pick.candidates(kit.DIR), { error: 'Only labels, users and milestones are offered', code: 'bad-request' });
  assert.equal(calls.length, 0);
  const refused = await pick.candidates(kit.DIR, { kind: 'users' });
  assert.deepEqual([refused.code, refused.nameWithOwner], ['forbidden', 'acme/widgets']);
  kit.setUp([], [{ name: 'origin', url: 'git@example.org:a/b.git' }]);
  assert.equal((await pick.candidates(kit.DIR, { kind: 'users' })).code, 'no-remote');
  assert.equal((await pick.templates(kit.DIR)).code, 'no-remote');
});

test('the templates are the Markdown files of .gitlab/issue_templates, read through the repository API', async () => {
  const calls = kit.setUp([
    [
      'GET /repository/tree?',
      kit.answer([
        { name: 'Bug.md', type: 'blob', path: '.gitlab/issue_templates/Bug.md' },
        { name: 'Feature Request.md', type: 'blob', path: '.gitlab/issue_templates/Feature Request.md' },
        { name: 'sub', type: 'tree', path: '.gitlab/issue_templates/sub' },
        { name: 'notes.txt', type: 'blob', path: '.gitlab/issue_templates/notes.txt' },
        { name: 'Empty.md', type: 'blob', path: '.gitlab/issue_templates/Empty.md' },
        { name: 'Big.md', type: 'blob', path: '.gitlab/issue_templates/Big.md' },
        { name: 'Raw.md', type: 'blob', path: '.gitlab/issue_templates/Raw.md' },
        { name: 'Gone.md', type: 'blob', path: '.gitlab/issue_templates/Gone.md' },
        { name: 'NoPath.md', type: 'blob' },
      ]),
    ],
    ['GET /repository/files/%2Egitlab%2Fissue_templates%2FBug%2Emd?ref=HEAD', file('## Steps\n\n1. one')],
    ['GET /repository/files/%2Egitlab%2Fissue_templates%2FFeature%20Request%2Emd?ref=HEAD', file('Idea: ')],
    ['GET /repository/files/%2Egitlab%2Fissue_templates%2FEmpty%2Emd', file('', { content: '' })],
    ['GET /repository/files/%2Egitlab%2Fissue_templates%2FBig%2Emd', file('x', { size: 70000 })],
    ['GET /repository/files/%2Egitlab%2Fissue_templates%2FRaw%2Emd', file('x', { encoding: 'text' })],
  ]);
  const result = await pick.templates(kit.DIR);
  assert.equal(calls[0].endpoint, '/repository/tree?path=%2Egitlab%2Fissue_templates&per_page=100');
  assert.deepEqual(result.templates, [
    { name: 'Bug', title: '', about: '', body: '## Steps\n\n1. one' },
    { name: 'Feature Request', title: '', about: '', body: 'Idea: ' },
  ]);
  assert.equal(result.nameWithOwner, 'acme/widgets');
});

test('a project with no template folder has no templates, and a refusal is said', async () => {
  kit.setUp([['GET /repository/tree?', kit.refusal(404, '404 Tree Not Found')]]);
  assert.deepEqual(await pick.templates(kit.DIR).then((r) => [r.ok, r.templates]), [true, []]);
  kit.setUp([['GET /repository/tree?', kit.refusal(403, '403 Forbidden')]]);
  assert.equal((await pick.templates(kit.DIR)).code, 'forbidden');
  kit.setUp([['GET /repository/tree?', kit.answer({ not: 'a list' })]]);
  assert.deepEqual(await pick.templates(kit.DIR).then((r) => r.templates), []);
});
