// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// src/main/gitlab/api.ts: the REST and GraphQL calls through `glab api` (a fake runner stands in for glab, with the
// answers glab 1.140 gave: `-i` prints the status line and the headers, then the body), and the checks of what may be asked.
const srcPaths = require('../testing/paths');
const { test, after } = require('node:test');
const assert = require('node:assert/strict');

const glab = require(srcPaths.file('src/main/gitlab/glab'));
const api = require(srcPaths.file('src/main/gitlab/api'));
after(() => glab.init({}));

const TARGET = { host: 'gitlab.com', path: 'acme/team/widgets' };

/** Sets up a fake glab; the calls it got are returned as they come. */
function fake(answer) {
  const calls = [];
  glab.init({
    runGlab: async (args, opts = {}) => {
      calls.push({ args, input: opts.input, timeoutMs: opts.timeoutMs, env: opts.env });
      return answer(args, opts, calls.length);
    },
  });
  return calls;
}
const ok = (stdout) => ({ stdout, stderr: '', code: 0 });
const headerLines = (headers) =>
  Object.entries(headers)
    .map(([name, value]) => name + ': ' + value + '\r\n')
    .join('');
const withHeaders = (body, headers = {}, status = '200 OK') => ok('HTTP/2.0 ' + status + '\r\nContent-Type: application/json\r\n' + headerLines(headers) + '\r\n' + body);

test('a REST read names the host and the endpoint, asks for the headers, and gives the JSON with the paging headers', async () => {
  const calls = fake(() => withHeaders('[{"iid":1}]', { 'X-Next-Page': '2', 'X-Total': '86', 'X-Page': '1' }));
  const result = await api.restGet(TARGET, api.projectEndpoint(TARGET, '/merge_requests?state=opened&per_page=2'));
  assert.deepEqual(calls[0].args, ['api', 'projects/acme%2Fteam%2Fwidgets/merge_requests?state=opened&per_page=2', '--hostname', 'gitlab.com', '-i', '-X', 'GET']);
  assert.equal(calls[0].input, null);
  assert.equal(calls[0].timeoutMs, glab.READ_TIMEOUT_MS);
  assert.deepEqual({ ...result, headers: undefined }, { ok: true, status: 200, json: [{ iid: 1 }], headers: undefined, nextPage: 2, total: 86 });
  assert.equal(result.headers['content-type'], 'application/json');
});

test('the last page has no next page, and an answer without a body is null', async () => {
  fake(() => withHeaders('[]', { 'X-Next-Page': '', 'X-Total': 'many' }));
  const last = await api.restGet(TARGET, 'projects');
  assert.deepEqual([last.nextPage, last.total, last.json], [null, null, []]);
  fake(() => ok('HTTP/2.0 204 No Content\n\n'));
  assert.deepEqual(await api.rest(TARGET, 'DELETE', 'projects/1/issues/2'), { ok: true, status: 204, json: null, headers: {}, nextPage: null, total: null });
  fake(() => ok('HTTP/2.0 200 OK\nX-Total: 3'));
  assert.equal((await api.restGet(TARGET, 'projects')).json, null, 'headers only: no blank line, no body');
});

test('a change sends its body as JSON on stdin and waits the longer time for a change', async () => {
  const calls = fake(() => withHeaders('{"id":9}', {}, '201 Created'));
  const result = await api.rest(TARGET, 'POST', api.projectEndpoint(TARGET, '/issues/3/notes'), { body: { body: 'hello' } });
  assert.deepEqual(calls[0].args, ['api', 'projects/acme%2Fteam%2Fwidgets/issues/3/notes', '--hostname', 'gitlab.com', '-i', '-X', 'POST', '--input', '-', '-H', 'Content-Type: application/json']);
  assert.equal(calls[0].input, '{"body":"hello"}');
  assert.equal(calls[0].timeoutMs, glab.ACTION_TIMEOUT_MS);
  assert.deepEqual([result.status, result.json], [201, { id: 9 }]);
  await api.rest(TARGET, 'PUT', 'projects/1', { body: {}, timeoutMs: 5 });
  assert.equal(calls[1].timeoutMs, 5);
});

test('glab failing, glab missing and an answer that cannot be read are failures in plain words', async () => {
  fake(() => ({ stdout: '{"message":"404 Project Not Found"}', stderr: 'glab: 404 Project Not Found (HTTP 404)\n', code: 1 }));
  assert.equal((await api.restGet(TARGET, 'projects/x')).code, 'not-found');
  fake(() => {
    throw Object.assign(new Error('x'), { code: 'glab-missing' });
  });
  assert.equal((await api.restGet(TARGET, 'projects/x')).code, 'glab-missing');
  fake(() => ok('not an http answer'));
  assert.deepEqual(await api.restGet(TARGET, 'projects/x'), { error: 'GitLab answered with something the app cannot read.', code: 'glab-failed' });
  fake(() => withHeaders('<html>'));
  assert.equal((await api.restGet(TARGET, 'projects/x')).code, 'glab-failed');
  fake(() => ok('HTTP/2.0 200 OK\nbroken header line\nX-Total: 4\n\n[]'));
  assert.equal((await api.restGet(TARGET, 'projects/x')).total, 4, 'a header line without a colon is passed over');
});

test('a host that reads as an option or has a path, and an endpoint that leaves the host, are not sent', async () => {
  const calls = fake(() => ok('{}'));
  const refused = { error: 'This is not a request the app sends to GitLab.', code: 'glab-failed' };
  for (const host of ['-evil', 'evil.com/x', 'a b', '', 'host:port', 'host:1:2', 'host:123456', 'x'.repeat(300), null]) assert.deepEqual(await api.restGet({ host }, 'user'), refused, String(host));
  for (const endpoint of ['-X', 'a/../b', '//evil.com/x', 'https://evil.com/x', 'x:/y', 'user name', 'a;b', '', null, `a${'b'.repeat(2100)}`]) assert.deepEqual(await api.restGet(TARGET, endpoint), refused, String(endpoint));
  assert.deepEqual(await api.rest(TARGET, 'TRACE', 'user'), refused);
  assert.deepEqual(await api.graphql('-evil', 'query { x }'), refused);
  assert.equal(calls.length, 0);
  assert.equal(api.validHost('git.example.com:8443'), true);
  assert.equal(api.validEndpoint('projects/1/issues?labels[]=a&per_page=2'), true);
});

test('a GraphQL query is sent with its variables on stdin and gives its data', async () => {
  const calls = fake(() => ok('{"data":{"project":{"name":"widgets"}}}'));
  const result = await api.graphql('git.example.com', 'query($p: ID!) { project(fullPath: $p) { name } }', { p: 'acme/widgets' });
  assert.deepEqual(calls[0].args, ['api', 'graphql', '--hostname', 'git.example.com', '--input', '-']);
  assert.deepEqual(JSON.parse(calls[0].input), { query: 'query($p: ID!) { project(fullPath: $p) { name } }', variables: { p: 'acme/widgets' } });
  assert.deepEqual(result, { ok: true, data: { project: { name: 'widgets' } } });
  fake(() => ok('{"data":null}'));
  assert.deepEqual(await api.graphql('gitlab.com', 'query { x }'), { ok: true, data: {} });
});

test('a GraphQL error, glab failing and an answer that cannot be read are failures in plain words', async () => {
  fake(() => ok('{"errors":[{"message":"Field x does not exist"}]}'));
  assert.deepEqual(await api.graphql('gitlab.com', 'query { x }'), { error: 'Field x does not exist', code: 'glab-failed' });
  fake(() => ok('{"errors":[{}]}'));
  assert.equal((await api.graphql('gitlab.com', 'query { x }')).error, 'GitLab could not answer the query.');
  fake(() => ok('{"errors":[],"data":null}'));
  assert.equal((await api.graphql('gitlab.com', 'query { x }')).ok, true, 'an empty list of errors is none');
  fake(() => ok('{"errors":[{"message":"partial"}],"data":{"a":1}}'));
  assert.deepEqual(await api.graphql('gitlab.com', 'query { x }'), { ok: true, data: { a: 1 } });
  fake(() => ({ stdout: '{"errors":[{"message":"Expected NAME"}]}', stderr: 'glab: Expected NAME\n', code: 1 }));
  assert.equal((await api.graphql('gitlab.com', 'query { x ')).error, 'Expected NAME');
  fake(() => ok('nope'));
  assert.equal((await api.graphql('gitlab.com', 'query { x }')).code, 'glab-failed');
  fake(() => ok(''));
  assert.equal((await api.graphql('gitlab.com', 'query { x }')).code, 'glab-failed', 'no answer at all');
  fake(() => {
    throw new Error('glab did not answer within 30 s');
  });
  assert.equal((await api.graphql('gitlab.com', 'query { x }')).error, 'glab did not answer within 30 s');
});

test('a host with a port goes in GITLAB_HOST, because glab refuses --hostname host:port', async () => {
  const calls = fake(() => withHeaders('{"id":1}'));
  await api.restGet({ host: 'localhost:8929' }, 'user');
  assert.deepEqual(calls[0].args, ['api', 'user', '-i', '-X', 'GET']);
  assert.deepEqual(calls[0].env, { GITLAB_HOST: 'localhost:8929' });
  await api.rest({ host: 'git.example.com:8443' }, 'POST', 'projects/1/issues', { body: { title: 'x' } });
  assert.deepEqual(calls[1].args, ['api', 'projects/1/issues', '-i', '-X', 'POST', '--input', '-', '-H', 'Content-Type: application/json']);
  assert.deepEqual(calls[1].env, { GITLAB_HOST: 'git.example.com:8443' });
  fake(() => ok('{"data":{"currentUser":{"username":"root"}}}'));
  const calls2 = fake(() => ok('{"data":{"a":1}}'));
  assert.deepEqual(await api.graphql('localhost:8929', 'query { a }'), { ok: true, data: { a: 1 } });
  assert.deepEqual(calls2[0].args, ['api', 'graphql', '--input', '-']);
  assert.deepEqual(calls2[0].env, { GITLAB_HOST: 'localhost:8929' });
  const plain = fake(() => withHeaders('{}'));
  await api.restGet(TARGET, 'user');
  assert.deepEqual(plain[0].env, {}, 'a host without a port leaves the environment alone');
});
