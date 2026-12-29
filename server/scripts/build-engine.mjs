// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The engine's part of dist/: src/main of the desktop app, with the stand-in (src/electron) where it asks for `electron`,
// its worker threads and the files it reads, laid out as the desktop app is so that src/main/app-paths.ts finds them.
import * as esbuild from 'esbuild';
import fs from 'node:fs';
import path from 'node:path';

/**
 * The source of a process or thread, as a path from server/.
 * @param {string} root the repository
 * @param {string} dir a folder of src/
 * @param {string} name
 */
function entry(root, dir, name) {
  const found = ['.ts', '.js'].map((ext) => path.join('src', dir, name + ext)).find((file) => fs.existsSync(path.join(root, file)));
  if (!found) throw new Error(`build: no src/${dir}/${name}.ts or .js`);
  return path.join('..', found);
}

/** The processes and threads of their own. */
function helpers(/** @type {string} */ root) {
  const workers = fs.readdirSync(path.join(root, 'src', 'workers')).filter((file) => /\.(ts|js)$/.test(file));
  const names = workers.map((file) => file.replace(/\.(ts|js)$/, ''));
  return {
    'main/agent-guard': entry(root, 'main', 'agent-guard'),
    'main/ide-bridge': entry(root, 'main', 'ide-bridge'),
    ...Object.fromEntries(names.map((name) => [`workers/${name}`, entry(root, 'workers', name)])),
  };
}

/** What is not code, and the two hooks sessions call by their path. */
function copyFiles(/** @type {string} */ server, /** @type {string} */ dist) {
  const root = path.join(server, '..');
  for (const file of ['agent-guard.js', 'btw-hook.js']) fs.copyFileSync(path.join(root, file), path.join(dist, file));
  fs.cpSync(path.join(root, 'templates'), path.join(dist, 'templates'), { recursive: true });
  const { version } = JSON.parse(fs.readFileSync(path.join(server, 'package.json'), 'utf8'));
  // server/package.json says "module": what is in dist/ is CommonJS, but the interface, which is .mjs.
  fs.writeFileSync(path.join(dist, 'package.json'), `${JSON.stringify({ name: 'axiboard-server', version, type: 'commonjs' }, null, 2)}\n`);
}

/** Keeps what is inside a bundle as dist/licenses/meta/<name>.json, for the licences (third-party-notices.mjs). */
function describe(/** @type {string} */ dist, /** @type {string} */ name, /** @type {{ metafile?: import('esbuild').Metafile }} */ { metafile }) {
  const meta = path.join(dist, 'licenses', 'meta');
  fs.mkdirSync(meta, { recursive: true });
  fs.writeFileSync(path.join(meta, `${name}.json`), JSON.stringify(metafile));
}

/**
 * @param {string} server the folder of server/
 * @param {string} [dist] where to build
 */
export async function buildEngine(server, dist = path.join(server, 'dist')) {
  const root = path.join(server, '..');
  const outdir = path.join(dist, 'out');
  /** @satisfies {import('esbuild').BuildOptions} */
  const common = {
    // The metafiles name every file from server/, as the licences look for them.
    absWorkingDir: server,
    metafile: true,
    outdir,
    bundle: true,
    format: 'cjs',
    platform: 'node',
    target: 'node26',
    packages: 'external',
    sourcemap: 'linked',
    logLevel: 'warning',
    logOverride: { 'commonjs-variable-in-esm': 'error' },
    alias: {
      electron: path.join(server, 'src', 'electron', 'index.ts'),
      'electron-updater': path.join(server, 'src', 'electron', 'updater.ts'),
    },
    // Only a Mac seals differently in a release build (src/main/secret-box.ts).
    define: { __AXIBOARD_RELEASE_BUILD__: 'false' },
  };
  const [engine, processes] = await Promise.all([esbuild.build({ ...common, entryPoints: { 'main/engine': path.join(server, 'src', 'engine', 'entry.ts') }, inject: [path.join(server, 'src', 'engine', 'console.ts')] }), esbuild.build({ ...common, entryPoints: helpers(root) })]);
  describe(dist, 'engine', engine);
  describe(dist, 'processes', processes);
  copyFiles(server, dist);
}
