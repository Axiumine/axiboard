// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Builds Axiboard Remote's installers into dist/desktop, with electron-builder:
//
//   npm run desktop:build:mac      a dmg and a zip, for Apple silicon (on a Mac)
//   npm run desktop:build:win      an installer, for x64 and arm64
//   npm run desktop:build:linux    an AppImage, a deb and a pacman package, x64 (the pacman one needs bsdtar)
//
// More arguments go to electron-builder: --x64, --arm64, --dir (the app alone, no installer).
// Nothing here is native, so a Mac builds them all. Windows builds its own and Linux its own;
// on Linux the Windows installer needs wine.

import { execFileSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const desktop = join(dirname(fileURLToPath(import.meta.url)), '..');
const root = join(desktop, '..');
const licenses = join(desktop, 'licenses');
const require = createRequire(import.meta.url);

/** resources/licenses: the app's licence, everything in it, and Electron's own. */
async function writeLicenses() {
  rmSync(licenses, { recursive: true, force: true });
  mkdirSync(join(licenses, 'electron'), { recursive: true });
  const load = async (file, name) => {
    const { build } = require('esbuild');
    const { outputFiles } = await build({ entryPoints: [join(root, 'src/licenses', file)], bundle: true, format: 'cjs', write: false });
    const module = { exports: {} };
    new Function('module', 'exports', outputFiles[0].text)(module, module.exports);
    return module.exports[name];
  };
  const list = [...(await load('licenses.generated.ts', 'LICENSES')), ...(await load('computer-licenses.generated.ts', 'COMPUTER_LICENSES'))];
  if (!list.some((entry) => entry.name === 'Electron')) throw new Error('The licences of Axiboard Remote are missing: run npm run build-licenses');
  copyFileSync(join(root, '..', 'LICENSE'), join(licenses, 'LICENSE.txt'));
  writeFileSync(
    join(licenses, 'THIRD-PARTY-NOTICES.txt'),
    list
      .slice(1)
      .map(({ name, version, license, url, text }) => `${name}${version ? ` ${version}` : ''}\n${license}${url ? `\n${url}` : ''}\n\n${text}\n`)
      .join(`\n${'-'.repeat(80)}\n\n`),
  );
  for (const file of ['LICENSE', 'LICENSES.chromium.html']) copyFileSync(join(desktop, 'node_modules/electron/dist', file), join(licenses, 'electron', file));
}

/** Every packed app carries its page and its licences, or there is no release of it. */
function check() {
  const dist = join(root, 'dist', 'desktop');
  const resources = readdirSync(dist, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .flatMap(({ name }) => {
      if (/^mac/.test(name)) return [join(dist, name, 'Axiboard Remote.app/Contents/Resources')];
      return /-unpacked$/.test(name) ? [join(dist, name, 'resources')] : [];
    });
  if (!resources.length) throw new Error(`No packed app in ${dist}`);
  for (const folder of resources) {
    for (const file of ['app.asar', 'licenses/LICENSE.txt', 'licenses/THIRD-PARTY-NOTICES.txt', 'licenses/electron/LICENSE', 'licenses/electron/LICENSES.chromium.html']) {
      if (!existsSync(join(folder, file)) || !statSync(join(folder, file)).size) throw new Error(`${join(folder, file)} is missing`);
    }
  }
}

/** Removes what a build before left of the systems asked for, and every unpacked app; the others' installers stay. */
function clean() {
  const dist = join(root, 'dist', 'desktop');
  if (!existsSync(dist)) return;
  const asked = ['mac', 'win', 'linux'].filter((system) => process.argv.includes(`--${system}`));
  for (const entry of readdirSync(dist, { withFileTypes: true })) {
    if (entry.isDirectory() || !asked.length || asked.some((system) => entry.name.includes(`-${system}-`))) rmSync(join(dist, entry.name), { recursive: true, force: true });
  }
}

/** The Mac's certificate and Apple's key: only the Mac's build gets them. Windows signs with its own (scripts/sign-win.mjs). */
const SIGNING = ['CSC_LINK', 'CSC_KEY_PASSWORD', 'APPLE_API_KEY', 'APPLE_API_KEY_ID', 'APPLE_API_ISSUER'];

/** electron-builder for one system (or the one this computer is, when none was asked), with the environment that system gets. */
function builder(system, rest) {
  const env = { ...process.env, CSC_IDENTITY_AUTO_DISCOVERY: 'false' };
  if (system !== 'mac' && (system || process.platform !== 'darwin')) for (const name of SIGNING) delete env[name];
  execFileSync(process.execPath, [join(desktop, 'node_modules/electron-builder/cli.js'), ...(system ? [`--${system}`] : []), ...rest, '--publish', 'never'], {
    cwd: desktop,
    stdio: 'inherit',
    // On a Mac: signed with the Developer ID of CSC_LINK, and notarized when APPLE_API_KEY, APPLE_API_KEY_ID and APPLE_API_ISSUER
    // are set (scripts/sign-mac.mjs); ad hoc without CSC_LINK. On Windows: signed with Azure Artifact Signing when the WINDOWS_SIGNING_*
    // variables are set (scripts/sign-win.mjs); not signed without them, unless WIN_CSC_LINK gives a certificate. None of whoever
    // builds is picked up by itself.
    env,
  });
}

clean();
await import('./build.mjs');
await writeLicenses();
const systems = ['mac', 'win', 'linux'].filter((system) => process.argv.includes(`--${system}`));
const rest = process.argv.slice(2).filter((argument) => !['--mac', '--win', '--linux'].includes(argument));
for (const system of systems.length ? systems : [null]) builder(system, rest);
check();
