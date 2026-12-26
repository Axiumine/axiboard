/** @jest-environment node */
// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
/**
 * `scripts/play/play.cjs` against a stand-in for GitHub and Google: which requests a read and an upload make,
 * and what happens when one is refused (docs/releasing.md). No request leaves the process.
 */
const { Buffer } = require('node:buffer');
const { mkdtempSync, rmSync, writeFileSync } = require('node:fs');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
const play = require('../play/play.cjs');
const BUNDLE = Buffer.from('a signed bundle');
const PLAY = 'https://androidpublisher.googleapis.com';
const EDITS = `${PLAY}/androidpublisher/v3/applications/com.example.app/edits`;
const UPLOAD = `${PLAY}/upload/androidpublisher/v3/applications/com.example.app/edits/e1/bundles?uploadType=media`;
const TRACK = `GET ${EDITS}/e1/tracks/internal`;
const ACCOUNT_URL =
  'https://iamcredentials.googleapis.com/v1/projects/-/serviceAccounts/release%40example.test:generateAccessToken';
const PROVIDER = 'projects/1/locations/global/workloadIdentityPools/github/providers/app';
const AUDIENCE = `//iam.googleapis.com/${PROVIDER}`;
const IDENTITY_URL = `https://github.example.test/token?v=2&audience=${encodeURIComponent(AUDIENCE)}`;
const ENV = {
  ACTIONS_ID_TOKEN_REQUEST_URL: 'https://github.example.test/token?v=2',
  ACTIONS_ID_TOKEN_REQUEST_TOKEN: 'request-token',
  GCP_WORKLOAD_IDENTITY_PROVIDER: PROVIDER,
  GCP_SERVICE_ACCOUNT: 'release@example.test',
};
const LOGIN = [`GET ${IDENTITY_URL}`, 'POST https://sts.googleapis.com/v1/token', `POST ${ACCOUNT_URL}`];
let folder = '';
let file = '';
beforeAll(() => {
  folder = mkdtempSync(join(tmpdir(), 'release-play-'));
  file = join(folder, 'app.aab');
  writeFileSync(file, BUNDLE);
});
afterAll(() => {
  rmSync(folder, { recursive: true, force: true });
});
/** Answers like GitHub and Google; `replies` replaces the answer to one `METHOD url`. */
function standIn(replies = {}) {
  const usual = {
    [`GET ${IDENTITY_URL}`]: { body: { value: 'identity' } },
    'POST https://sts.googleapis.com/v1/token': { body: { access_token: 'federated' } },
    [`POST ${ACCOUNT_URL}`]: { body: { accessToken: 'access' } },
    [`POST ${EDITS}`]: { body: { id: 'e1' } },
    [TRACK]: { body: {} },
    [`POST ${UPLOAD}`]: { body: { versionCode: 515145 } },
    [`PUT ${EDITS}/e1/tracks/internal`]: { body: {} },
    [`POST ${EDITS}/e1:commit`]: { body: {} },
    [`DELETE ${EDITS}/e1`]: { body: '' },
  };
  const seen = [];
  const fetchFn = (url, request) => {
    const call = `${request.method} ${url}`;
    seen.push({ call, request });
    const reply = replies[call] ?? usual[call];
    if (reply === undefined) throw new Error(`unexpected request: ${call}`);
    const { status = 200, body } = reply;
    const text = typeof body === 'string' ? body : JSON.stringify(body);
    return Promise.resolve({ ok: status < 400, status, text: () => Promise.resolve(text) });
  };
  const run = (env = ENV) =>
    play.main(['--package', 'com.example.app', '--file', file, '--version', '1.0.0'], env, fetchFn);
  const storeVersion = () => play.storeVersion(ENV, 'com.example.app', fetchFn);
  return { run, storeVersion, seen, calls: () => seen.map(({ call }) => call) };
}
it('logs in without a key, uploads the bundle and makes it the release of the internal track', async () => {
  const { run, seen, calls } = standIn();
  await expect(run()).resolves.toBe(515145);
  expect(calls()).toEqual([
    ...LOGIN,
    `POST ${EDITS}`,
    TRACK,
    `POST ${UPLOAD}`,
    `PUT ${EDITS}/e1/tracks/internal`,
    `POST ${EDITS}/e1:commit`,
  ]);
  const authorization = seen.map(({ request }) => request.headers.authorization);
  expect(authorization.slice(0, 3)).toEqual(['Bearer request-token', undefined, 'Bearer federated']);
  expect(new Set(authorization.slice(3))).toEqual(new Set(['Bearer access']));
  expect(JSON.parse(String(seen[1]?.request.body))).toMatchObject({
    audience: AUDIENCE,
    subjectToken: 'identity',
  });
  expect(seen[5]?.request.body).toEqual(BUNDLE);
  expect(JSON.parse(String(seen[6]?.request.body))).toEqual({
    track: 'internal',
    releases: [{ name: '1.0.0', versionCodes: ['515145'], status: 'completed' }],
  });
});
it('replaces an older version', async () => {
  const { run } = standIn({
    [TRACK]: { body: { releases: [{ name: '0.9.9', status: 'completed' }] } },
  });
  await expect(run()).resolves.toBe(515145);
});
it.each(['1.0.0', '1.0.1'])('uploads nothing over %s', async (current) => {
  const { run, calls } = standIn({
    [TRACK]: { body: { releases: [{ name: current, status: 'completed' }] } },
  });
  await expect(run()).rejects.toThrow(`the internal track has ${current}: 1.0.0 is not newer`);
  expect(calls()).not.toContain(`POST ${UPLOAD}`);
  expect(calls().at(-1)).toBe(`DELETE ${EDITS}/e1`);
});
it.each([
  [`POST ${UPLOAD}`, { status: 403, body: { error: { message: 'no permission' } } }, '403 no permission'],
  [`POST ${UPLOAD}`, { status: 502, body: '<html>bad gateway' }, '502 <html>bad gateway'],
  [`POST ${UPLOAD}`, { body: {} }, 'without a version code'],
  [`PUT ${EDITS}/e1/tracks/internal`, { status: 400, body: { error: { message: 'draft app' } } }, '400 draft app'],
  [`POST ${EDITS}/e1:commit`, { status: 500, body: '' }, 'the commit failed: 500'],
])('closes the edit and says why when %s answers %j', async (call, reply, message) => {
  const { run, calls } = standIn({ [call]: reply });
  await expect(run()).rejects.toThrow(message);
  expect(calls().at(-1)).toBe(`DELETE ${EDITS}/e1`);
});
it('reports the first error when the edit cannot be closed either', async () => {
  const { run } = standIn({
    [`POST ${UPLOAD}`]: { status: 403, body: { error: { message: 'no permission' } } },
    [`DELETE ${EDITS}/e1`]: { status: 500, body: '' },
  });
  await expect(run()).rejects.toThrow('403 no permission');
});
it.each([
  [LOGIN[0], { status: 401, body: '' }, 'identity token failed: 401'],
  [LOGIN[0], { body: {} }, 'without an identity token'],
  [LOGIN[1], { status: 400, body: { error_description: 'wrong repository' } }, '400 wrong repository'],
  [LOGIN[2], { status: 403, body: { error: { message: 'denied' } } }, '403 denied'],
])('stops before Play when %s answers %j', async (call, reply, message) => {
  const { run, calls } = standIn({ [String(call)]: reply });
  await expect(run()).rejects.toThrow(message);
  expect(calls().filter((made) => made.includes(PLAY))).toEqual([]);
});
it.each(Object.keys(ENV))('makes no request without %s', async (name) => {
  const { run, seen } = standIn();
  await expect(run({ ...ENV, [name]: '' })).rejects.toThrow(/id-token: write|is not set/);
  expect(seen).toEqual([]);
});
it.each(['--package', '--file', '--version'])('needs %s', async (missing) => {
  const args = Object.entries({ '--package': 'p', '--file': file, '--version': '1.0.0' });
  const argv = args.filter(([flag]) => flag !== missing).flat();
  await expect(play.main(argv, ENV, () => Promise.reject(new Error('called')))).rejects.toThrow(
    `${missing} is required`,
  );
});
it('refuses a version that is not one', async () => {
  const argv = ['--package', 'p', '--file', file, '--version', '1.0'];
  await expect(play.main(argv, ENV, () => Promise.reject(new Error('called')))).rejects.toThrow('is not a release tag');
});
describe('storeVersion', () => {
  const read = (releases) => standIn({ [TRACK]: { body: { releases } } });
  it('reads the version from the name of the release and changes nothing', async () => {
    const { storeVersion, calls } = read([{ name: '1.2.3', status: 'completed' }]);
    await expect(storeVersion()).resolves.toBe('1.2.3');
    expect(calls()).toEqual([...LOGIN, `POST ${EDITS}`, TRACK, `DELETE ${EDITS}/e1`]);
  });
  it.each([
    ['no release', undefined, null],
    ['a draft only', [{ name: '9.0.0', status: 'draft' }], null],
    ['a name that Play Console made', [{ name: '515145 (0.1.0)', status: 'completed' }], '0.1.0'],
    [
      'two releases, the higher as a number',
      [
        { name: '1.10.0', status: 'inProgress' },
        { name: '1.9.0', status: 'completed' },
      ],
      '1.10.0',
    ],
  ])('with %s', async (_case, releases, version) => {
    await expect(read(releases).storeVersion()).resolves.toBe(version);
  });
  it.each([{ name: 'first try', status: 'completed' }, { status: 'completed' }])(
    'does not guess the version of %j',
    async (unnamed) => {
      await expect(read([unnamed]).storeVersion()).rejects.toThrow('has no version in its name');
    },
  );
  it('closes the edit and says why when the track cannot be read', async () => {
    const { storeVersion, calls } = standIn({
      [TRACK]: { status: 403, body: { error: { message: 'no permission' } } },
    });
    await expect(storeVersion()).rejects.toThrow('403 no permission');
    expect(calls().at(-1)).toBe(`DELETE ${EDITS}/e1`);
  });
});
