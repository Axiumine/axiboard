// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The internal testing track of Google Play, through the Play Developer Publishing API (docs/releasing.md): which
// version it has (`storeVersion`, for scripts/play/plan.cjs) and the upload of a bundle (the command below). It has no dependency and there is no stored key: the job's GitHub identity token is
// exchanged at Google's Security Token Service for a federated token, which acts as the service account
// (Workload Identity Federation). No token is ever printed.
//
//   node scripts/play/play.cjs --package <application id> --file <signed.aab> --version <1.2.3>
//
// Environment, set by GitHub for a job with `id-token: write`: ACTIONS_ID_TOKEN_REQUEST_URL and
// ACTIONS_ID_TOKEN_REQUEST_TOKEN. Set as repository variables: GCP_WORKLOAD_IDENTITY_PROVIDER
// (projects/<n>/locations/global/workloadIdentityPools/<pool>/providers/<id>) and GCP_SERVICE_ACCOUNT.
//
// The track is a constant: this script cannot publish to the public.
'use strict';

const { readFileSync } = require('node:fs');
const { parseArgs } = require('node:util');

const { compareVersions, versionOfTag } = require('./versions.cjs');

const TRACK = 'internal';
const HOST = 'https://androidpublisher.googleapis.com';
const API = `${HOST}/androidpublisher/v3/applications`;
const UPLOAD_API = `${HOST}/upload/androidpublisher/v3/applications`;
const STS_URL = 'https://sts.googleapis.com/v1/token';
const IAM_URL = 'https://iamcredentials.googleapis.com/v1/projects/-/serviceAccounts';
const PLAY_SCOPE = 'https://www.googleapis.com/auth/androidpublisher';

/** Sends a request and returns the JSON answer, or throws with the status and the message of the server. */
async function send(fetchFn, what, url, { method = 'GET', token, json, bytes } = {}) {
  const headers = {};
  if (token !== undefined) headers.authorization = `Bearer ${token}`;
  if (json !== undefined) headers['content-type'] = 'application/json';
  if (bytes !== undefined) headers['content-type'] = 'application/octet-stream';
  const body = json === undefined ? bytes : JSON.stringify(json);
  const response = await fetchFn(url, { method, headers, ...(body === undefined ? {} : { body }) });
  const text = await response.text();
  let answer = {};
  try {
    answer = text === '' ? {} : JSON.parse(text);
  } catch {
    // Not JSON: the status and the start of the text are all there is.
  }
  if (!response.ok) {
    const reason = answer.error?.message ?? answer.error_description ?? text.slice(0, 200);
    throw new Error(`${what} failed: ${response.status} ${reason}`.trim());
  }
  return answer;
}

function required(value, message) {
  if (typeof value !== 'string' || value === '') throw new Error(message);
  return value;
}

/** An access token for the Play API, from the identity token that GitHub gives this job. */
async function login(env, fetchFn) {
  const noIdentity = 'no GitHub identity token: the job needs the permission id-token: write';
  const requestUrl = required(env.ACTIONS_ID_TOKEN_REQUEST_URL, noIdentity);
  const requestToken = required(env.ACTIONS_ID_TOKEN_REQUEST_TOKEN, noIdentity);
  const provider = required(env.GCP_WORKLOAD_IDENTITY_PROVIDER, 'GCP_WORKLOAD_IDENTITY_PROVIDER is not set');
  const account = required(env.GCP_SERVICE_ACCOUNT, 'GCP_SERVICE_ACCOUNT is not set');

  const audience = `//iam.googleapis.com/${provider}`;
  const url = `${requestUrl}${requestUrl.includes('?') ? '&' : '?'}audience=${encodeURIComponent(audience)}`;
  const identity = await send(fetchFn, 'the GitHub identity token', url, { token: requestToken });
  const federated = await send(fetchFn, 'the Google token exchange', STS_URL, {
    method: 'POST',
    json: {
      grantType: 'urn:ietf:params:oauth:grant-type:token-exchange',
      audience,
      scope: 'https://www.googleapis.com/auth/cloud-platform',
      requestedTokenType: 'urn:ietf:params:oauth:token-type:access_token',
      subjectTokenType: 'urn:ietf:params:oauth:token-type:jwt',
      subjectToken: required(identity.value, 'GitHub answered without an identity token'),
    },
  });
  const acting = await send(
    fetchFn,
    'acting as the service account',
    `${IAM_URL}/${encodeURIComponent(account)}:generateAccessToken`,
    {
      method: 'POST',
      token: required(federated.access_token, 'Google answered without a federated token'),
      json: { scope: [PLAY_SCOPE] },
    },
  );
  return required(acting.accessToken, 'Google answered without an access token');
}

/**
 * Runs `work(edit)` in one edit of the app. Play applies an edit at its commit, so nothing stays behind when a
 * step fails. Without `commit` the edit is only a view, and it is closed again.
 */
async function inEdit({ fetchFn, token, packageName }, { commit }, work) {
  const app = encodeURIComponent(packageName);
  const edits = `${API}/${app}/edits`;
  const { id } = await send(fetchFn, 'opening an edit', edits, { method: 'POST', token, json: {} });
  const url = `${edits}/${id}`;
  const close = () => send(fetchFn, 'closing the edit', url, { method: 'DELETE', token });
  try {
    const result = await work({
      get: (what, path) => send(fetchFn, what, `${url}/${path}`, { token }),
      put: (what, path, json) => send(fetchFn, what, `${url}/${path}`, { method: 'PUT', token, json }),
      upload: (bytes) =>
        send(fetchFn, 'the upload', `${UPLOAD_API}/${app}/edits/${id}/bundles?uploadType=media`, {
          method: 'POST',
          token,
          bytes,
        }),
    });
    if (commit) await send(fetchFn, 'the commit', `${url}:commit`, { method: 'POST', token });
    else await close();
    return result;
  } catch (error) {
    // Best effort: an edit that stays open only expires.
    await close().catch(() => {});
    throw error;
  }
}

/**
 * The highest version on the track, or null when testers have none. Play keeps the version of a bundle to
 * itself, so it is read from the name of the release, which `release` sets. A name without a version (a release
 * made by hand) is an error: guessing could upload the same version every night.
 */
async function versionOnTrack(edit) {
  const { releases = [] } = await edit.get(`reading the ${TRACK} track`, `tracks/${TRACK}`);
  const versions = releases
    .filter(({ status }) => status !== 'draft')
    .map(({ name = '' }) => {
      const version = /\d+\.\d+\.\d+/.exec(name)?.[0];
      if (version === undefined) {
        throw new Error(`the release "${name}" of the ${TRACK} track has no version in its name`);
      }
      return version;
    });
  return versions.sort(compareVersions).at(-1) ?? null;
}

/** The version that testers have, or null. Changes nothing. */
async function storeVersion(env, packageName, fetchFn = fetch) {
  const token = await login(env, fetchFn);
  return inEdit({ fetchFn, token, packageName }, { commit: false }, versionOnTrack);
}

/**
 * Makes `bytes` the release of the track, named after its version, and returns its version code. Refuses when the
 * track has the same version or a newer one, so a run started by hand on an old tag cannot take testers back.
 */
function release(context, { bytes, version }) {
  return inEdit(context, { commit: true }, async (edit) => {
    const current = await versionOnTrack(edit);
    if (current !== null && compareVersions(current, version) >= 0) {
      throw new Error(`the ${TRACK} track has ${current}: ${version} is not newer`);
    }
    const versionCode = Number((await edit.upload(bytes)).versionCode);
    if (!Number.isInteger(versionCode) || versionCode < 1) {
      throw new Error('Play answered the upload without a version code');
    }
    await edit.put(`the ${TRACK} track`, `tracks/${TRACK}`, {
      track: TRACK,
      releases: [{ name: version, versionCodes: [String(versionCode)], status: 'completed' }],
    });
    return versionCode;
  });
}

async function main(argv, env, fetchFn = fetch) {
  const string = { type: 'string' };
  const { values } = parseArgs({
    args: argv,
    options: { package: string, file: string, version: string },
  });
  const packageName = required(values.package, '--package is required');
  const version = versionOfTag(`v${required(values.version, '--version is required')}`);
  const bytes = readFileSync(required(values.file, '--file is required'));
  const token = await login(env, fetchFn);
  return release({ fetchFn, token, packageName }, { bytes, version });
}

module.exports = { main, storeVersion };

if (require.main === module) {
  main(process.argv.slice(2), process.env).then(
    (versionCode) => {
      process.stdout.write(`on the ${TRACK} track: version code ${versionCode}\n`);
    },
    (error) => {
      process.stderr.write(`play: ${error.message}\n`);
      process.exitCode = 1;
    },
  );
}
