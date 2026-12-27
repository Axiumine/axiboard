// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// @ts-check
// after-pack-screen.js — builds the program that sees the screen of a Mac, and
// uses its mouse and keyboard (mac/screen, in Swift), into the packed app, as
// Contents/Helpers/<app> Screen.app: an app of its own, with an id of its own,
// so that the permissions for that are given to it and not to Axiboard, and to
// what Axiboard starts. scripts/sign-mac.mjs signs it, with no entitlement at
// all.
//
// It needs Xcode, or its command line tools. A build that cannot make it stops,
// as for git-mq: an app without it could not look at the screen, and nobody
// would know. AXIBOARD_SKIP_SCREEN=1 builds without it, on purpose. The other
// systems need none, and neither does an app for a Mac with an Intel processor,
// which is not made.

const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const { ARCH_NAMES, messageOf } = require('./after-pack-common');

/**
 * What electron-builder passes to the hook, as far as this step reads it.
 * @typedef {{ electronPlatformName: string, arch: number | string, appOutDir: string, packager: { appInfo: { productFilename: string, id: string, version: string } } }} ScreenContext
 */

/**
 * The app the program is for: its name, its id and its version, and the folder with its icon, when there is one.
 * @typedef {{ name: string, id: string, version: string, resources?: string }} App
 */

/**
 * Runs a program and waits for it (execFileSync, replaced in tests).
 * @typedef {(file: string, args: string[], options: { stdio: 'inherit' }) => unknown} Run
 */

const ROOT = path.join(__dirname, '..');
const SOURCE = path.join(ROOT, 'mac', 'screen', 'source');
const MAIN = path.join(ROOT, 'src', 'main');
/** What the app and the program both go by. */
const LISTS = [path.join(MAIN, 'screen', 'private-apps.json'), path.join(MAIN, 'hands', 'never-apps.json'), path.join(MAIN, 'hands', 'allowed-keys.json')];
/** The oldest macOS with the calls it uses (SCScreenshotManager); the app runs on older ones, without it. */
const OLDEST = '14.0';
/** What src/main/screen/mac-program.ts starts. */
const EXECUTABLE = 'axiboard-screen';
const ICON = 'icon.icns';

/** @param {string} text */
const escaped = (text) => text.replaceAll('&', '&amp;').replaceAll('<', '&lt;');

/**
 * The Info.plist: a program without a window or an icon in the Dock.
 * @param {App} app
 */
function infoPlist({ name, id, version }) {
  const texts = {
    CFBundleDevelopmentRegion: 'en',
    CFBundleDisplayName: `${name} Screen`,
    CFBundleExecutable: EXECUTABLE,
    CFBundleIconFile: ICON,
    CFBundleIdentifier: `${id}.screen`,
    CFBundleInfoDictionaryVersion: '6.0',
    CFBundleName: `${name} Screen`,
    CFBundlePackageType: 'APPL',
    CFBundleShortVersionString: version,
    CFBundleVersion: version,
    LSMinimumSystemVersion: OLDEST,
  };
  const lines = Object.entries(texts).map(([key, text]) => `  <key>${key}</key>\n  <string>${escaped(text)}</string>`);
  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
${lines.join('\n')}
  <key>LSUIElement</key>
  <true/>
</dict>
</plist>
`;
}

/**
 * Builds the program into `folder`, not signed yet.
 * @param {string} folder
 * @param {App} app
 * @param {Run} [run]
 * @returns {string} where it is
 */
function buildScreenProgram(folder, app, run = execFileSync) {
  const program = path.join(folder, `${app.name} Screen.app`);
  const contents = path.join(program, 'Contents');
  const resources = path.join(contents, 'Resources');
  fs.rmSync(program, { recursive: true, force: true });
  for (const dir of ['MacOS', 'Resources']) fs.mkdirSync(path.join(contents, dir), { recursive: true });
  fs.writeFileSync(path.join(contents, 'Info.plist'), infoPlist(app));
  for (const list of LISTS) fs.copyFileSync(list, path.join(resources, path.basename(list)));
  const icon = app.resources && path.join(app.resources, ICON);
  if (icon && fs.existsSync(icon)) fs.copyFileSync(icon, path.join(resources, ICON));
  const files = fs
    .readdirSync(SOURCE)
    .filter((name) => name.endsWith('.swift'))
    .sort()
    .map((name) => path.join(SOURCE, name));
  const options = ['-swift-version', '5', '-O', '-j4', '-module-name', 'AxiboardScreen', '-target', `arm64-apple-macos${OLDEST}`];
  run('/usr/bin/xcrun', ['swiftc', ...options, ...files, '-o', path.join(contents, 'MacOS', EXECUTABLE)], { stdio: 'inherit' });
  return program;
}

/**
 * electron-builder's afterPack step.
 * @param {ScreenContext} context
 * @param {{ run?: Run, env?: NodeJS.ProcessEnv, log?: (line: string) => void }} [tools]
 * @returns {Promise<void>}
 */
async function afterPack(context, { run = execFileSync, env = process.env, log = console.log } = {}) {
  const arch = typeof context.arch === 'number' ? ARCH_NAMES[context.arch] : context.arch;
  if (context.electronPlatformName !== 'darwin' || arch !== 'arm64') return;
  if (env.AXIBOARD_SKIP_SCREEN === '1') {
    log('  • the program that sees the screen is left out  reason=AXIBOARD_SKIP_SCREEN');
    return;
  }
  const { productFilename: name, id, version } = context.packager.appInfo;
  // nosemgrep: ajinabraham.njsscan.traversal.resolve_path_traversal.join_resolve_path_traversal -- the build's own output folder, from electron-builder's pack context: no user input
  const contents = path.join(context.appOutDir, `${name}.app`, 'Contents');
  try {
    const program = buildScreenProgram(path.join(contents, 'Helpers'), { name, id, version, resources: path.join(contents, 'Resources') }, run);
    log(`  • the program that sees the screen  file=${path.basename(program)}`);
  } catch (err) {
    throw new Error(`The program that sees the screen (mac/screen) could not be built: ${messageOf(err)}. It needs Xcode or its command line tools (xcode-select --install); AXIBOARD_SKIP_SCREEN=1 builds without it.`, { cause: err });
  }
}

module.exports = { afterPack, buildScreenProgram, infoPlist };
