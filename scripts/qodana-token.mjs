// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Where QODANA_TOKEN comes from, in the order the owner decided:
//
//   1. Infisical, when it is configured: the settings are in the environment or in the repository's .env
//      (INFISICAL_URL, INFISICAL_CLIENT_ID, INFISICAL_CLIENT_SECRET, INFISICAL_PROJECT_ID, INFISICAL_ENVIRONMENT):
//      a machine identity logs in with Universal Auth and reads the secret from the folder /main of the Axiboard
//      project (INFISICAL_SECRET_PATH names another). With only INFISICAL_PROJECT_ID and INFISICAL_ENVIRONMENT set, the
//      `infisical` CLI is the route: it must be installed and logged in (or hold INFISICAL_TOKEN).
//   2. the repository's .env file (a linked worktree reads the main working tree's, which is where the file lives);
//   3. the process environment. (The release workflow reads the token from Infisical itself, with OIDC: release.yml.)
//
// Infisical configured but unusable (a gap in its settings, wrong credentials, unreachable, no secret) is a failure with
// the cause, never a fall back to 2 or 3: a gate that quietly used another token would hide a broken setup.
//
// TLS verification stays on. The instance may sit behind the owner's own CA: Node trusts the system store and the file
// NODE_EXTRA_CA_CERTS names, which this module reads even when only .env sets it (Node reads that variable at start-up).
// A process that runs with NODE_TLS_REJECT_UNAUTHORIZED=0 is refused.
//
// Messages name settings, statuses and error codes. They never hold a value, and the token goes nowhere but into the
// answer: the caller passes it on in a child's environment.
import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import tls from 'node:tls';
import { parseEnv } from 'node:util';
import { run } from './run-program.mjs';

export const TOKEN_NAME = 'QODANA_TOKEN';
export const DEFAULT_FOLDER = '/main';
export const REQUEST_TIMEOUT_MS = 10_000;

const SETTINGS = [
  'INFISICAL_URL',
  'INFISICAL_CLIENT_ID',
  'INFISICAL_CLIENT_SECRET',
  'INFISICAL_PROJECT_ID',
  'INFISICAL_ENVIRONMENT',
];
// Any of these asks for the API route; PROJECT_ID and ENVIRONMENT alone ask for the CLI.
const API_ONLY = ['INFISICAL_URL', 'INFISICAL_CLIENT_ID', 'INFISICAL_CLIENT_SECRET'];
const CLI_SETTINGS = ['INFISICAL_PROJECT_ID', 'INFISICAL_ENVIRONMENT'];

/** @typedef {NodeJS.Dict<string>} Settings */
/** @typedef {'infisical' | 'infisical-cli' | 'env-file' | 'environment'} TokenSource */
/** @typedef {Pick<typeof import('node:tls'), 'getCACertificates' | 'setDefaultCACertificates'>} TrustStore */
/** @typedef {(file: string) => string | undefined} ReadText */
/**
 * What the token is looked up with, replaced in tests.
 * @typedef {{ fetch: typeof fetch, run: import('./run-program.mjs').RunProgram, readFile: ReadText, trust: (settings: Settings) => void }} Deps
 */
/**
 * An entry of an Infisical folder, as far as this file reads it.
 * @typedef {{ secretKey: string, secretValue: string, secretValueHidden?: unknown }} SecretEntry
 */
/** The API of the instance the requests go to. @typedef {{ fetch: typeof fetch, origin: string, settings: Settings }} Api */
/**
 * What `fetch` rejects with: Node's error, whose cause may carry a code.
 * @typedef {Error & { cause?: { code?: string } }} FetchError
 */

/** @type {(value: unknown) => value is unknown[]} */
const isList = (value) => Array.isArray(value);
/** @type {(error: unknown) => error is NodeJS.ErrnoException} */
const isSystemError = (error) => error instanceof Error;

/**
 * What `value?.[name]` reads, of data whose shape is not known.
 * @param {unknown} value
 * @param {string} name
 * @returns {unknown}
 */
const propertyOf = (value, name) => Reflect.get(Object(value), name);

/** A token that cannot be had. The message names settings and statuses, never a value. */
export class TokenError extends Error {
  constructor(/** @type {string} */ message) {
    super(message);
    /** @type {string} */
    this.name = 'TokenError';
  }
}

/**
 * The text of a file, or undefined when there is none.
 * @param {string} file
 */
export function readText(file) {
  try {
    return readFileSync(file, 'utf8');
  } catch (error) {
    if (isSystemError(error) && error.code === 'ENOENT') return undefined;
    throw new TokenError(`Cannot read ${file} (${isSystemError(error) && error.code})`);
  }
}

/**
 * The certificates Node trusts: its own, the system's and the file NODE_EXTRA_CA_CERTS names.
 * @param {{ tlsModule: TrustStore, readFile: ReadText }} tools
 * @param {Settings} settings
 */
export function installTrust({ tlsModule, readFile }, settings) {
  const pems = new Set([...tlsModule.getCACertificates('default'), ...tlsModule.getCACertificates('system')]);
  const extra = settings.NODE_EXTRA_CA_CERTS;

  if (extra) {
    const pem = readFile(extra);
    if (pem === undefined) throw new TokenError('NODE_EXTRA_CA_CERTS names a file that does not exist');
    pems.add(pem);
  }

  tlsModule.setDefaultCACertificates([...pems]);
}

/** @returns {Deps} */
function defaultDeps() {
  return {
    fetch: globalThis.fetch,
    run,
    readFile: readText,
    trust: (/** @type {Settings} */ settings) => {
      installTrust({ tlsModule: tls, readFile: readText }, settings);
    },
  };
}

/**
 * The main working tree of a linked worktree, where the .env of the repository lives; undefined when it is `root`.
 * @param {string} root
 * @param {Deps} deps
 */
function mainTreeOf(root, deps) {
  const answer = deps.run('git', ['-C', root, 'rev-parse', '--git-common-dir']);
  if (answer.status !== 0) return undefined;

  const main = dirname(resolve(root, answer.stdout.trim()));
  return main === resolve(root) ? undefined : main;
}

/**
 * The .env of `root`, or of its main working tree.
 * @param {string} root
 * @param {Deps} deps
 * @returns {{ file: string | undefined, values: Settings }}
 */
function readEnvFile(root, deps) {
  for (const dir of [root, mainTreeOf(root, deps)]) {
    const text = dir === undefined ? undefined : deps.readFile(join(dir, '.env'));
    if (text !== undefined) return { file: join(String(dir), '.env'), values: parseEnv(text) };
  }

  return { file: undefined, values: {} };
}

/**
 * The file's settings, completed by those of the process environment: a value that is set wins, an empty one never.
 * @param {Settings} fileValues
 * @param {NodeJS.ProcessEnv} env
 */
function settingsOf(fileValues, env) {
  const settings = { ...fileValues };
  for (const [name, value] of Object.entries(env)) {
    if (value) settings[name] = value;
  }
  return settings;
}

/**
 * @param {Settings} settings
 * @param {string[]} names
 */
function requireSettings(settings, names) {
  const missing = names.filter((name) => !settings[name]);
  if (missing.length > 0) throw new TokenError(`Infisical is configured with a gap, missing: ${missing.join(', ')}`);
}

/**
 * The folder the secret is in.
 * @param {Settings} settings
 */
function folderOf(settings) {
  const folder = settings.INFISICAL_SECRET_PATH || DEFAULT_FOLDER;
  if (!folder.startsWith('/')) throw new TokenError('Not a folder starting with "/": INFISICAL_SECRET_PATH');
  return folder;
}

/**
 * The failure of a request that got no answer: Node's code for it, never its message, which quotes the address.
 * @param {FetchError} error
 */
function unreachable(error) {
  const code = error.cause?.code ?? error.name;
  const hint = /CERT|VERIFY|SELF_SIGNED/.test(code)
    ? '. Check its certificate: the system store and NODE_EXTRA_CA_CERTS are trusted'
    : '';
  return new TokenError(`Infisical cannot be reached (${code})${hint}`);
}

/**
 * @param {{ fetch: typeof fetch, url: string, init: RequestInit, what: string }} request
 * @returns {Promise<unknown>}
 */
async function send({ fetch, url, init, what }) {
  // A redirect would carry the identity's credential to wherever it points.
  /** @type {RequestInit} */
  const options = { ...init, redirect: 'error', signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) };
  const response = await fetch(url, options).catch((/** @type {FetchError} */ error) => {
    throw unreachable(error);
  });

  if (!response.ok) throw new TokenError(`Infisical refused ${what}: HTTP ${response.status}`);

  // The parser's own message quotes the text around a failure, which here may be a secret: it is dropped.
  return response.json().catch(() => undefined);
}

function unexpected(/** @type {string} */ what) {
  return new TokenError(`Infisical answered ${what} with something unexpected`);
}

/** @param {Api} api */
async function logIn({ fetch, origin, settings }) {
  const what = 'the login';
  const answer = await send({
    fetch,
    what,
    url: `${origin}/api/v1/auth/universal-auth/login`,
    init: {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ clientId: settings.INFISICAL_CLIENT_ID, clientSecret: settings.INFISICAL_CLIENT_SECRET }),
    },
  });
  const accessToken = propertyOf(answer, 'accessToken');

  if (typeof accessToken !== 'string' || accessToken === '') throw unexpected(what);
  return accessToken;
}

/** @type {(entry: unknown) => entry is SecretEntry} */
const isSecretEntry = (entry) => typeof propertyOf(entry, 'secretKey') === 'string' && typeof propertyOf(entry, 'secretValue') === 'string';

/**
 * The entries of a folder, the weakest first: what it imports, then what it holds itself.
 * @param {unknown} answer
 * @param {string} what
 */
function entriesOf(answer, what) {
  /** @type {{ secrets?: unknown, imports?: unknown }} */
  const { secrets, imports = [] } = Object(answer ?? {});
  if (!isList(imports)) throw unexpected(what);

  const lists = [...imports.map((imported) => propertyOf(imported, 'secrets')), secrets];
  if (!lists.every(isList)) throw unexpected(what);

  const entries = lists.flat();
  if (!entries.every(isSecretEntry)) {
    throw unexpected(what);
  }
  return entries;
}

/** @param {Api & { folder: string, accessToken: string }} request */
async function readFolder({ fetch, origin, settings, folder, accessToken }) {
  const what = 'the secret folder';
  const query = new URLSearchParams({
    projectId: String(settings.INFISICAL_PROJECT_ID),
    environment: String(settings.INFISICAL_ENVIRONMENT),
    secretPath: folder,
    viewSecretValue: 'true',
    expandSecretReferences: 'true',
    includeImports: 'true',
  });
  const answer = await send({
    fetch,
    what,
    url: `${origin}/api/v4/secrets?${query.toString()}`,
    init: { method: 'GET', headers: { authorization: `Bearer ${accessToken}` } },
  });

  return entriesOf(answer, what);
}

/**
 * The token from the Infisical server: Universal Auth login, then the folder.
 * @param {{ settings: Settings, env: NodeJS.ProcessEnv, deps: Deps }} options
 */
async function readFromApi({ settings, env, deps }) {
  requireSettings(settings, SETTINGS);

  const folder = folderOf(settings);
  const url = URL.parse(String(settings.INFISICAL_URL));
  if (url?.protocol !== 'https:') throw new TokenError('Not an https URL: INFISICAL_URL');
  if (env.NODE_TLS_REJECT_UNAUTHORIZED === '0') {
    throw new TokenError('TLS verification is off (NODE_TLS_REJECT_UNAUTHORIZED=0): unset it, the login carries a credential');
  }

  deps.trust(settings);

  const common = { fetch: deps.fetch, origin: url.origin, settings };
  const entries = await readFolder({ ...common, folder, accessToken: await logIn(common) });
  // The last entry wins, as in the other repositories: the folder's own value over an import's.
  const entry = entries.findLast((candidate) => candidate.secretKey === TOKEN_NAME && candidate.secretValue !== '');

  if (entry === undefined) throw new TokenError(`Infisical holds no ${TOKEN_NAME} in ${folder}`);
  if (entry.secretValueHidden === true) {
    throw new TokenError(`Infisical hides the value of ${TOKEN_NAME}: let the identity read secret values`);
  }
  return entry.secretValue;
}

/**
 * The token through the `infisical` CLI, which must be installed and logged in.
 * @param {{ settings: Settings, deps: Deps }} options
 */
function readFromCli({ settings, deps }) {
  requireSettings(settings, CLI_SETTINGS);

  if (deps.run('infisical', ['--version']).status !== 0) {
    throw new TokenError(
      'Infisical is configured by INFISICAL_PROJECT_ID and INFISICAL_ENVIRONMENT alone, which is the CLI route, ' +
        'and the infisical CLI is not installed: install it, or set INFISICAL_URL, INFISICAL_CLIENT_ID and INFISICAL_CLIENT_SECRET',
    );
  }

  const loggedIn = Boolean(settings.INFISICAL_TOKEN) || deps.run('infisical', ['user', 'get', 'token', '--plain', '--silent']).status === 0;
  if (!loggedIn) throw new TokenError('The infisical CLI is not logged in: run `infisical login`');

  const args = ['secrets', 'get', TOKEN_NAME, '--plain', '--silent'];
  args.push('--projectId', String(settings.INFISICAL_PROJECT_ID), '--env', String(settings.INFISICAL_ENVIRONMENT), '--path', folderOf(settings));

  const answer = deps.run('infisical', args);
  const token = answer.stdout.trim();
  if (answer.status !== 0 || token === '') {
    const cause = answer.stderr.trim().split('\n')[0].slice(0, 200);
    throw new TokenError(`The infisical CLI could not read ${TOKEN_NAME} (exit ${answer.status}): ${cause}`);
  }
  return token;
}

/**
 * Answers `{ token, source }`, `source` being 'infisical', 'infisical-cli', 'env-file' or 'environment'. Throws
 * `TokenError` when there is none or Infisical was asked for and failed.
 *
 * `deps` is for tests: `fetch`, `run` (a program), `readFile` and `trust` (which certificates Node trusts).
 * @param {{ root: string, env?: NodeJS.ProcessEnv, deps?: Partial<Deps> }} options
 * @returns {Promise<{ token: string, source: TokenSource }>}
 */
export async function resolveQodanaToken({ root, env = process.env, deps: given = {} }) {
  const deps = { ...defaultDeps(), ...given };
  const { file, values } = readEnvFile(root, deps);
  const settings = settingsOf(values, env);

  if (SETTINGS.some((name) => settings[name])) {
    const viaApi = API_ONLY.some((name) => settings[name]);
    const token = viaApi ? await readFromApi({ settings, env, deps }) : readFromCli({ settings, deps });
    return { token, source: viaApi ? 'infisical' : 'infisical-cli' };
  }
  if (values[TOKEN_NAME]) return { token: values[TOKEN_NAME], source: 'env-file' };
  if (env[TOKEN_NAME]) return { token: env[TOKEN_NAME], source: 'environment' };

  throw new TokenError(
    `No ${TOKEN_NAME}: Infisical is not configured (INFISICAL_* settings), ${file ?? 'the .env file'} holds none ` +
      'and the environment has none',
  );
}
