// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// @ts-check
// after-pack-speech.js — checks that the packed app has the dictation library,
// transcribe-cpp, for the system it is for. npm brings it, at the version of
// package.json and with the checksums of package-lock.json, and
// package.json's build.files and build.asarUnpack put its native part
// outside the archive, where the system can open it.
//
// npm installs the native part of the computer it runs on, so an app for
// another arch may lack it: the build stops and says how to get it, rather
// than ship an app that cannot take dictation. AXIBOARD_SKIP_SPEECH=1 builds
// without it, on purpose. There is no library for Windows on Arm: that app has
// no dictation, and must not carry the one for x64.
//
// Each build also asks npm for the latest transcribe-cpp, and Hugging Face
// whether the models are still where src/main/speech/catalog.ts says, without
// downloading them. What it finds is a warning (in GitHub Actions too) and
// stops nothing: update the version, or the catalog, in a commit of its own.

const fs = require('fs');
const path = require('path');
const { ARCH_NAMES, resourcesDir, isNewerVersion, messageOf } = require('./after-pack-common');

/** @typedef {import('./after-pack-common').PackContext} PackContext */

/**
 * The native packages of a system: transcribe-cpp's (`library`, with the `file` the app opens) and koffi's, which calls
 * it from Node (`binding`, with its `node` module).
 * @typedef {{ library: string, file: string, binding: string, node: string }} SpeechTarget
 */

/**
 * A model of the catalog, and where it is downloaded from.
 * @typedef {{ name: string, bytes: number, sha256: string, address: string }} ModelAddress
 */

/** @type {string} */
const LIBRARY_VERSION = require('../package.json').dependencies['transcribe-cpp'];
const LATEST = 'https://registry.npmjs.org/transcribe-cpp/latest';
const ASK_MS = 10_000;

/**
 * The native packages for an Electron platform and arch, or null when there are none.
 * @param {string} platform
 * @param {string} arch
 * @returns {SpeechTarget | null}
 */
function speechTarget(platform, arch) {
  /** @type {Record<string, { made: string, file: string }>} */
  const systems = {
    'darwin-arm64': { made: 'metal', file: 'libtranscribe.dylib' },
    'linux-arm64': { made: 'cpu-vulkan', file: 'libtranscribe.so' },
    'linux-x64': { made: 'cpu-vulkan', file: 'libtranscribe.so' },
    'win32-x64': { made: 'cpu-vulkan', file: 'transcribe.dll' },
  };
  const name = `${platform}-${arch}`;
  const system = systems[name];
  return system ? { library: `${name}-${system.made}`, file: system.file, binding: `koffi-${name}`, node: `${platform}_${arch}/koffi.node` } : null;
}

/**
 * The folders in `dir`, or none when it is not there.
 * @param {string} dir
 * @returns {string[]}
 */
const foldersIn = dir => (fs.existsSync(dir) ? fs.readdirSync(dir) : []);

/**
 * Stop the build when the native packages of an app are not its system's, whole and of the right version.
 * @param {string} modules the app's node_modules outside its archive
 * @param {SpeechTarget | null} target
 */
function checkLibrary(modules, target) {
  const others = [
    ...foldersIn(path.join(modules, '@transcribe-cpp')).filter(name => name !== target?.library),
    ...foldersIn(path.join(modules, '@koromix')).filter(name => name !== target?.binding),
  ];
  if (others.length) throw new Error(`The app carries the dictation library of another system (${others.join(', ')}): see build.files in package.json`);
  if (!target) return;
  const contract = `@transcribe-cpp/${target.library}/contract.json`;
  const missing = [`@transcribe-cpp/${target.library}/${target.file}`, contract, `@koromix/${target.binding}/${target.node}`]
    .filter(file => !fs.existsSync(path.join(modules, file)));
  if (missing.length) {
    /** @type {{ packages: Record<string, { version: string } | undefined> }} */
    const { packages } = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'package-lock.json'), 'utf8'));
    const koffi = packages['node_modules/koffi']?.version;
    throw new Error(`The app lacks ${missing.join(', ')}, which dictation needs. For an arch that is not this computer's, first run: `
      + `npm install --no-save --force @transcribe-cpp/${target.library}@${LIBRARY_VERSION} @koromix/${target.binding}@${koffi}. `
      + 'Set AXIBOARD_SKIP_SPEECH=1 to build without it on purpose.');
  }
  /** @type {{ version: string }} */
  const { version } = JSON.parse(fs.readFileSync(path.join(modules, contract), 'utf8'));
  if (version !== LIBRARY_VERSION) throw new Error(`The app carries the native part of transcribe-cpp ${version}, not of ${LIBRARY_VERSION}: run npm ci`);
}

/**
 * The latest transcribe-cpp on npm, or null when it cannot be read.
 * @param {string} [url]
 * @returns {Promise<string | null>}
 */
async function latestLibrary(url = LATEST) {
  try {
    const res = await fetch(url, { headers: { 'User-Agent': 'axiboard-build' }, signal: AbortSignal.timeout(ASK_MS) });
    /** @type {{ version?: unknown }} */
    const { version } = await res.json();
    return typeof version === 'string' && /^\d+\.\d+\.\d+$/.test(version) ? version : null;
  } catch {
    return null;
  }
}

/**
 * Every file dictation may download, each once.
 * @returns {ModelAddress[]}
 */
function modelFiles() {
  // The .ts extension is what node loads here; the scripts config does not allow it in an import path.
  // @ts-ignore TS5097
  const { ENGINES, VOICE_DETECTOR, addressOf } = require('../src/main/speech/catalog.ts');
  /** @type {import('../src/main/speech/catalog').ModelFile[]} */
  const files = [VOICE_DETECTOR, ...ENGINES.map((/** @type {import('../src/main/speech/catalog').SpeechEngine} */ engine) => engine.file)];
  return files.map(file => ({ name: file.name, bytes: file.bytes, sha256: file.sha256, address: addressOf(file) }));
}

/**
 * What is wrong at the address of a model, or null. Hugging Face says the size and the SHA-256 of a file before it sends
 * the reader to it.
 * @param {ModelAddress} file
 * @returns {Promise<string | null>}
 */
async function addressProblem({ name, bytes, sha256, address }) {
  /** @type {Response} */
  let res;
  try {
    res = await fetch(address, { method: 'HEAD', redirect: 'manual', headers: { 'User-Agent': 'axiboard-build' }, signal: AbortSignal.timeout(ASK_MS) });
  } catch (err) {
    return `${name}: ${address} does not answer (${messageOf(err)})`;
  }
  if (res.status >= 400) return `${name}: ${address} answers HTTP ${res.status}`;
  const isSame = res.headers.get('x-linked-size') === String(bytes) && res.headers.get('x-linked-etag') === `"${sha256}"`;
  return isSame ? null : `${name}: ${address} is another file now`;
}

/**
 * What is wrong at the addresses of the models, in the order of the catalog.
 * @param {ModelAddress[]} files
 * @returns {Promise<string[]>}
 */
async function addressProblems(files) {
  const found = await Promise.all(files.map(addressProblem));
  return found.filter(problem => problem !== null);
}

/**
 * `ask`, which asks once per build and not once per packed arch.
 * @template T
 * @param {() => Promise<T>} ask
 * @returns {() => Promise<T>}
 */
function once(ask) {
  /** @type {Promise<T> | null} */
  let asked = null;
  return () => {
    asked ??= ask();
    return asked;
  };
}
const latestOnce = once(() => latestLibrary());
const problemsOnce = once(() => addressProblems(modelFiles()));

/**
 * What a build has to say of the library and of the models, that stops nothing, as lines of its output.
 * @param {{ latest: () => Promise<string | null>, problems: () => Promise<string[]>, env: NodeJS.ProcessEnv }} asked
 * @returns {Promise<string[]>}
 */
async function warnings({ latest, problems, env }) {
  const mark = env.GITHUB_ACTIONS === 'true' ? '::warning::' : '  • ';
  const [newest, moved] = await Promise.all([latest(), problems()]);
  return [
    ...(newest && isNewerVersion(newest, LIBRARY_VERSION) ? [`transcribe-cpp ${newest} is out, the app carries ${LIBRARY_VERSION}: update it in package.json`] : []),
    ...moved.map(problem => `a speech model is not where src/main/speech/catalog.ts says: ${problem}`),
  ].map(message => `${mark}${message}`);
}

/**
 * Check the dictation library of a packed app; `latest` and `problems` are replaced in tests.
 * @param {PackContext} context
 * @param {{ latest?: () => Promise<string | null>, problems?: () => Promise<string[]>, env?: NodeJS.ProcessEnv, log?: (line: string) => void }} [options]
 * @returns {Promise<void>}
 */
async function afterPack(context, { latest = latestOnce, problems = problemsOnce, env = process.env, log = console.log } = {}) {
  const platform = context.electronPlatformName;
  const arch = ARCH_NAMES[context.arch] || String(context.arch);
  if (env.AXIBOARD_SKIP_SPEECH === '1') {
    log('  • dictation not checked (AXIBOARD_SKIP_SPEECH=1): this app may have none');
    return;
  }
  const target = speechTarget(platform, arch);
  // nosemgrep: ajinabraham.njsscan.traversal.resolve_path_traversal.join_resolve_path_traversal -- paths of the build itself (electron-builder's context, constants), no user input
  const resources = resourcesDir({ platform, appOutDir: context.appOutDir, productFilename: context.packager.appInfo.productFilename });
  checkLibrary(path.join(resources, 'app.asar.unpacked', 'node_modules'), target);
  if (!target) {
    log(`  • dictation: no library for ${platform}-${arch}; the app there has none`);
    return;
  }
  log(`  • dictation: transcribe-cpp ${LIBRARY_VERSION} (${target.library})`);
  for (const line of await warnings({ latest, problems, env })) log(line);
}

module.exports = afterPack;
module.exports.default = afterPack;
Object.assign(module.exports, { afterPack, speechTarget, latestLibrary, modelFiles, addressProblems, LIBRARY_VERSION });
