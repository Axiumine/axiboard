// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The folder that runs by itself: the launcher, the Node it carries, and app/ with the build and its production packages.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));

/** The packages with a native part: compiled or downloaded for the carried Node, and loaded once to check it. */
export const NATIVE = ['better-sqlite3', 'node-pty'];

/** A peer of @opentui/react that only a developer's run loads (DEV=true), and goes on without. */
const UNUSED = ['react-devtools-core'];

/** What a native package carries only to be compiled. */
const BUILD_ONLY = ['deps', 'src', 'third_party', 'binding.gyp', 'build/Release/obj', 'build/Release/obj.target', 'build/Release/.deps'];

const readJson = (file) => JSON.parse(fs.readFileSync(file, 'utf8'));

/** The launcher, and the file that says how this copy was installed. */
export function writeLauncher(root, kind = 'archive') {
  const launcher = path.join(root, 'bin', 'axiboard-server');
  fs.mkdirSync(path.dirname(launcher), { recursive: true });
  fs.copyFileSync(path.join(HERE, 'axiboard-server.sh'), launcher);
  // eslint-disable-next-line sonarjs/file-permissions -- the launcher is run by every user of the computer
  fs.chmodSync(launcher, 0o755);
  fs.writeFileSync(path.join(root, 'install-kind'), `${kind}\n`);
}

/**
 * What a copy needs to get a new version from inside (src/electron/updater.ts): the installer, which the running version
 * uses for the next one, and the file by which the desktop's code takes the copy for one that looks for releases.
 */
export function writeUpdater(root) {
  const resources = path.join(root, 'resources');
  fs.mkdirSync(resources, { recursive: true });
  fs.copyFileSync(path.join(HERE, '..', 'install-server.sh'), path.join(resources, 'install-server.sh'));
  fs.writeFileSync(path.join(resources, 'app-update.yml'), '# This copy looks for new releases of Axiboard Server.\n');
}

/** Node's program and its licence, from a Node distribution unpacked in `nodeDir`. */
export function copyNode(nodeDir, root) {
  const node = path.join(root, 'node', 'bin', 'node');
  const licenses = path.join(root, 'resources', 'licenses', 'node');
  fs.mkdirSync(path.dirname(node), { recursive: true });
  fs.mkdirSync(licenses, { recursive: true });
  fs.copyFileSync(path.join(nodeDir, 'bin', 'node'), node);
  // eslint-disable-next-line sonarjs/file-permissions -- the carried Node is run by every user of the computer
  fs.chmodSync(node, 0o755);
  fs.copyFileSync(path.join(nodeDir, 'LICENSE'), path.join(licenses, 'LICENSE'));
}

/**
 * The package.json and lockfile npm installs from, laid out as the repository is, so that the `file:../shared` of the
 * lockfile stays true. npm runs the install scripts of the native packages only.
 */
function stageManifests(serverDir, work) {
  const server = path.join(work, 'server');
  fs.mkdirSync(server, { recursive: true });
  fs.mkdirSync(path.join(work, 'shared'), { recursive: true });
  const manifest = readJson(path.join(serverDir, 'package.json'));
  manifest.allowScripts = { ...manifest.allowScripts, ...Object.fromEntries(NATIVE.map((name) => [name, true])) };
  fs.writeFileSync(path.join(server, 'package.json'), JSON.stringify(manifest, null, 2));
  fs.copyFileSync(path.join(serverDir, 'package-lock.json'), path.join(server, 'package-lock.json'));
  fs.copyFileSync(path.join(serverDir, '..', 'shared', 'package.json'), path.join(work, 'shared', 'package.json'));
  return server;
}

/** What app/package.json keeps: what says the version and how Node reads the files. */
export function appManifest({ name, version, description, license, type, engines, dependencies = {} }) {
  const installed = { ...dependencies };
  delete installed['@axiboard/shared'];
  return { name, version, private: true, type, description, license, engines, dependencies: installed };
}

/** The production packages of server/, installed with the carried Node, in app/node_modules. */
export function installPackages({ serverDir, root, nodeDir, run = execFileSync, env = process.env }) {
  const work = fs.mkdtempSync(path.join(path.dirname(root), '.packages-'));
  try {
    const server = stageManifests(serverDir, work);
    const npm = path.join(nodeDir, 'lib', 'node_modules', 'npm', 'bin', 'npm-cli.js');
    run(path.join(nodeDir, 'bin', 'node'), [npm, 'ci', '--omit=dev', '--no-audit', '--no-fund'], {
      cwd: server,
      env: { ...env, PATH: `${path.join(nodeDir, 'bin')}${path.delimiter}${env.PATH}` },
      stdio: 'inherit',
    });
    const modules = path.join(root, 'app', 'node_modules');
    fs.mkdirSync(path.dirname(modules), { recursive: true });
    fs.renameSync(path.join(server, 'node_modules'), modules);
    // The link to shared/: the build has it inside its own files.
    fs.rmSync(path.join(modules, '@axiboard'), { recursive: true, force: true });
    fs.writeFileSync(path.join(root, 'app', 'package.json'), `${JSON.stringify(appManifest(readJson(path.join(serverDir, 'package.json'))), null, 2)}\n`);
  } finally {
    fs.rmSync(work, { recursive: true, force: true });
  }
}

/** The files of a native package's prebuilds that are for another system or processor. */
function otherPrebuilds(prebuilds, arch) {
  if (!fs.existsSync(prebuilds)) return [];
  const own = [`linux-${arch}`, `linux-${arch}.node`];
  return fs
    .readdirSync(prebuilds)
    .filter((name) => !own.includes(name))
    .map((name) => path.join(prebuilds, name));
}

/** Takes out of app/node_modules what no run needs: what only compiles the native packages, and other computers' programs. */
export function prunePackages(root, arch) {
  for (const name of UNUSED) fs.rmSync(path.join(root, 'app', 'node_modules', name), { recursive: true, force: true });
  for (const name of NATIVE) {
    const dir = path.join(root, 'app', 'node_modules', name);
    const unused = [...BUILD_ONLY.map((part) => path.join(dir, part)), ...otherPrebuilds(path.join(dir, 'prebuilds'), arch)];
    for (const file of unused) fs.rmSync(file, { recursive: true, force: true });
  }
}

/** The code that loads each native package once: a module for another Node or processor stops the build here. */
export function loadCheck(names) {
  const checks = {
    'better-sqlite3': "new (require('better-sqlite3'))(':memory:').prepare('select 1').get();",
    'node-pty': "require('node-pty').spawn('true', [], {}).onExit(() => {});",
  };
  return names.map((name) => checks[name]).join('\n');
}

/** Loads the native packages the app has with the carried Node. */
export function checkNative(root, run = execFileSync) {
  const app = path.join(root, 'app');
  const present = NATIVE.filter((name) => fs.existsSync(path.join(app, 'node_modules', name)));
  if (present.length) run(path.join(root, 'node', 'bin', 'node'), ['-e', loadCheck(present)], { cwd: app, stdio: 'inherit' });
  return present;
}

/**
 * The library of the dictation, transcribe-cpp, is loaded when it is first used and not when it is imported: the code asks
 * it what it can run on, which a library that does not load cannot say.
 */
const SPEECH_CHECK = ["const { getAvailableBackendsAsync } = await import('transcribe-cpp');", 'const found = await getAvailableBackendsAsync();', "if (found.length === 0) throw new Error('transcribe-cpp found nothing to run on: its library did not load');"].join('\n');

/** Loads the library of the dictation the app has with the carried Node. Answers whether it has one. */
export function checkSpeech(root, run = execFileSync) {
  const app = path.join(root, 'app');
  if (!fs.existsSync(path.join(app, 'node_modules', 'transcribe-cpp'))) return false;
  const env = { ...process.env };
  // The library that is checked is the one the app carries.
  delete env.TRANSCRIBE_LIBRARY;
  run(path.join(root, 'node', 'bin', 'node'), ['--input-type=module', '-e', SPEECH_CHECK], { cwd: app, env, stdio: 'inherit' });
  return true;
}

/** app/dist: the build of server/, as it wrote it. */
export function copyBuild(distDir, root) {
  const entry = path.join(distDir, 'out', 'tui', 'index.mjs');
  if (!fs.existsSync(entry)) throw new Error(`${entry} is missing: npm run build in server/ makes it`);
  fs.cpSync(distDir, path.join(root, 'app', 'dist'), { recursive: true, dereference: true });
}

// Run, not imported: `node folder.mjs <folder>` checks the dictation of a packed folder on another system, as CI does in
// the image a container runs from (.github/actions/server-pack).
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  if (!checkSpeech(process.argv[2])) throw new Error(`${process.argv[2]} carries no transcribe-cpp`);
}
