// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The engine's part of dist/: src/main of the desktop app, with the stand-in (src/electron) where it asks for `electron`,
// its worker threads and the files it reads, laid out as the desktop app is so that src/main/app-paths.ts finds them.
import * as esbuild from 'esbuild';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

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

/**
 * The processes of their own: what they write to stdout is read by whoever started them. utility-host is the server's own,
 * which loads the worker of a helper process (src/electron/utility-process.ts).
 */
function processes(/** @type {string} */ root) {
  return { 'main/agent-guard': entry(root, 'main', 'agent-guard'), 'main/ide-bridge': entry(root, 'main', 'ide-bridge'), 'main/utility-host': path.join('src', 'electron', 'utility-host.ts') };
}

/** The workers. A thread's console is the process's screen: theirs writes to the log. */
function workers(/** @type {string} */ root) {
  const files = fs.readdirSync(path.join(root, 'src', 'workers')).filter((file) => /\.(ts|js)$/.test(file));
  const names = files.map((file) => file.replace(/\.(ts|js)$/, ''));
  return Object.fromEntries(names.map((name) => [`workers/${name}`, entry(root, 'workers', name)]));
}

/**
 * The page a paired device draws an agent's interface in (show_ui), built as the desktop app builds it. It takes the
 * packages of the root, which a build for a release has.
 */
async function deviceGenUi(/** @type {string} */ server, /** @type {string} */ dist) {
  const root = path.join(server, '..');
  if (!fs.existsSync(path.join(root, 'src', 'renderer', 'genui', 'device-page.tsx'))) return;
  if (!fs.existsSync(path.join(root, 'node_modules', '@openuidev', 'react-ui'))) {
    console.warn('build: without the packages of the root (npm ci there), phones get no page for show_ui');
    return;
  }
  // tsx, which the tests run on, wraps a dynamic import in a branch that only a CommonJS module would take.
  // eslint-disable-next-line no-unsanitized/method -- the repository's own script, at a path made here and by nobody else
  const { buildDeviceGenUi } = await import(pathToFileURL(path.join(root, 'scripts', 'build-renderer.mjs')).href); /* c8 ignore next */
  const outDir = path.join(dist, 'out', 'renderer');
  fs.mkdirSync(outDir, { recursive: true });
  await buildDeviceGenUi({ from: server, outDir, metaFile: path.join(dist, 'licenses', 'meta', 'genui-device.json') });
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
export function describe(/** @type {string} */ dist, /** @type {string} */ name, /** @type {{ metafile?: import('esbuild').Metafile }} */ { metafile }) {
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
      '@axiboard/shared': path.join(root, 'shared', 'src'),
    },
    // Only a Mac seals differently in a release build (src/main/secret-box.ts).
    define: { __AXIBOARD_RELEASE_BUILD__: 'false' },
  };
  const inject = (/** @type {string} */ name) => [path.join(server, 'src', 'engine', name)];
  // Both lists first: a source that is missing stops here, with no build left running to fail by itself.
  const [apart, inThreads] = [processes(root), workers(root)];
  const [engine, own, threads] = await Promise.all([
    esbuild.build({ ...common, entryPoints: { 'main/engine': path.join(server, 'src', 'engine', 'entry.ts') }, inject: inject('console.ts') }),
    esbuild.build({ ...common, entryPoints: apart }),
    esbuild.build({ ...common, entryPoints: inThreads, inject: inject('worker-console.ts') }),
  ]);
  describe(dist, 'engine', engine);
  describe(dist, 'processes', own);
  describe(dist, 'workers', threads);
  await deviceGenUi(server, dist);
  copyFiles(server, dist);
}
