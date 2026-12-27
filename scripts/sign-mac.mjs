// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Signs and notarizes the Mac app (electron-builder's build.mac.sign and build.artifactBuildCompleted).
//
// A release is signed with Axiboard's Developer ID Application certificate, a certificate of Apple's. macOS takes each
// release as the same app, because the identity of a Developer ID app is its team (its designated requirement names the
// team, `codesign -d -r-`): the updater can put a release in place of the running one (src/main/app-updates.ts), the
// permissions and the Keychain access given to the app stay, and Gatekeeper opens a download without a question once
// Apple has notarized it.
//
// electron-builder puts the certificate of CSC_LINK (a .p12 file, or its content in base64) and CSC_KEY_PASSWORD in a
// keychain of the build, but picks from it only a certificate it can name: this one is picked here, by its team. Without
// CSC_LINK the app is signed ad hoc, as any build made from the source: it runs, and does not replace itself.
//
// The microphone is an entitlement of the app and of Electron's helpers (build/entitlements.mac.app.plist): gh, glab,
// herdr-core and the other programs in the app are signed without it (build/entitlements.mac.plist). The program that sees
// the screen (mac/screen) has none at all (build/entitlements.mac.screen.plist): what the user lets it see is for it alone,
// so no library may be put in it and no variable may change what it loads.
//
// Notarization asks for four things of everything in the app: the hardened runtime, a secure timestamp, the entitlements
// and the Developer ID. Each nested program (gh, glab, herdr-core, node-pty's helper, better-sqlite3, Electron's
// helpers) is signed with them one by one, by @electron/osx-sign. electron-builder sends the app to Apple and staples the
// ticket to it when APPLE_API_KEY (the path of the key file), APPLE_API_KEY_ID and APPLE_API_ISSUER are set; the dmg is
// sent, and stapled, as it is made (artifactBuildCompleted), because electron-builder does not.
import { X509Certificate } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { basename } from 'node:path';
import { fileURLToPath } from 'node:url';

/** The Apple team of Axiboard's Developer ID: the identity of the app, whichever certificate of it signs. */
export const TEAM = '8WSJPMPR2V';

const SCREEN_ENTITLEMENTS = fileURLToPath(new URL('../build/entitlements.mac.screen.plist', import.meta.url));
const SECURITY = '/usr/bin/security';
const XCRUN = '/usr/bin/xcrun';

/**
 * @typedef {(file: string, args: string[]) => string | Buffer} Run
 * @typedef {Record<string, string | undefined>} Env
 */

/** The SHA-1 fingerprint of a certificate, as codesign names it. */
const fingerprint = (/** @type {X509Certificate} */ cert) => cert.fingerprint.replaceAll(':', '');

/**
 * The SHA-1 of the Developer ID Application certificate of the team that has its key in the keychain (the search list
 * of the user when there is none). A certificate is renewed: of several, the one that lasts longest.
 * @param {Run} run
 * @param {string | undefined} keychain
 * @returns {string}
 */
export function developerId(run, keychain) {
  const where = keychain ? [keychain] : [];
  const withKey = new Set(String(run(SECURITY, ['find-identity', '-p', 'codesigning', ...where])).match(/(?<=\) )[0-9A-F]{40}(?= )/g));
  const pems = String(run(SECURITY, ['find-certificate', '-a', '-p', ...where])).match(/-----BEGIN CERTIFICATE-----[^-]+-----END CERTIFICATE-----/g) ?? [];
  const ours = pems
    .map((pem) => new X509Certificate(pem))
    .filter((cert) => withKey.has(fingerprint(cert)) && /^OU=(.+)$/m.exec(cert.subject)?.[1] === TEAM && /^CN=Developer ID Application: /m.test(cert.subject))
    .sort((a, b) => Date.parse(b.validTo) - Date.parse(a.validTo));
  const [best] = ours;
  if (!best) throw new Error(`CSC_LINK does not hold a Developer ID Application certificate of the Apple team ${TEAM}, with its key: a build signed with another one would not be the same app, and no installed app could be updated to it.`);
  return fingerprint(best);
}

/**
 * Loaded when it is needed, so that Axiboard Remote's build, which signs with its own copy, does not need this repository's packages.
 * @param {import('@electron/osx-sign').SignOptions} options
 */
const signBundle = (options) => {
  /** @type {typeof import('@electron/osx-sign')} */
  const osxSign = createRequire(import.meta.url)('@electron/osx-sign');
  return osxSign.sign(options);
};

/**
 * What electron-builder would sign with, but for two: it knows only the app and "everything in it". Electron's helpers get
 * the entitlements of the app, since a helper is what asks the system for the microphone; the program that sees the screen
 * gets none, and the hardened runtime in any build.
 * @param {import('@electron/osx-sign').SignOptions} wanted
 * @returns {import('@electron/osx-sign').SignOptions}
 */
function eachAsItIs(wanted) {
  const { optionsForFile, ...options } = wanted;
  if (!optionsForFile) return options;
  const name = basename(options.app, '.app');
  const helpers = `${options.app}/Contents/Frameworks/${name} Helper`;
  const screen = `${options.app}/Contents/Helpers/${name} Screen.app`;
  return {
    ...options,
    optionsForFile: (file, about) => {
      const given = optionsForFile(file, about);
      if (file.startsWith(screen)) return { ...given, entitlements: SCREEN_ENTITLEMENTS, hardenedRuntime: true };
      return file.startsWith(helpers) ? { ...given, entitlements: optionsForFile(options.app, about).entitlements } : given;
    },
  };
}

/**
 * @param {import('@electron/osx-sign').SignOptions} planned what electron-builder would sign with
 * @param {unknown} [_packager]
 * @param {{ run?: Run, env?: Env, signApp?: (options: import('@electron/osx-sign').SignOptions) => Promise<void> }} [tools]
 * @returns {Promise<void>}
 */
export async function sign(planned, _packager, { run = execFileSync, env = process.env, signApp = signBundle } = {}) {
  const options = eachAsItIs(planned);
  const { keychain, optionsForFile } = options;
  if (!keychain) {
    // Apple would reject an app that is not signed with the Developer ID, after minutes of waiting.
    if (env.AXIBOARD_RELEASE_BUILD === '1') throw new Error('This is a release build (AXIBOARD_RELEASE_BUILD=1) and has no CSC_LINK: it must be signed with the Developer ID.');
    if (env.APPLE_API_KEY) throw new Error('APPLE_API_KEY is set and CSC_LINK is not: Apple notarizes only an app signed with the Developer ID.');
    await signApp(options);
    return;
  }
  await signApp({
    ...options,
    identity: developerId(run, keychain),
    // The hardened runtime on every program in the app, whatever the configuration says: Apple refuses one without it.
    optionsForFile: (file, about) => ({ ...optionsForFile?.(file, about), hardenedRuntime: true }),
  });
}

/**
 * What notarytool needs to sign in to Apple with the App Store Connect key, or null without it.
 * @param {Env} env
 */
function notaryKey({ APPLE_API_KEY: key, APPLE_API_KEY_ID: id, APPLE_API_ISSUER: issuer }) {
  return key && id && issuer ? ['--key', key, '--key-id', id, '--issuer', issuer] : null;
}

/**
 * Signs a dmg, sends it to Apple, waits for the answer and staples the ticket to it: the app inside is notarized by
 * electron-builder, the dmg is another file to Apple. Called for each file electron-builder has made, while the keychain of
 * the build still holds the certificate (electron-builder deletes it when the build ends, before afterAllArtifactBuild runs). A build without the
 * Developer ID or without the key leaves the dmg as it is.
 * @param {{ file: string, packager: { codeSigningInfo: { value: Promise<{ keychainFile?: string | null }> } } }} built
 * @param {{ run?: Run, env?: Env }} [tools]
 * @returns {Promise<void>}
 */
export async function artifactBuildCompleted({ file, packager }, { run = execFileSync, env = process.env } = {}) {
  const key = notaryKey(env);
  if (!file.endsWith('.dmg') || !env.CSC_LINK || !key) return;
  const { keychainFile } = await packager.codeSigningInfo.value;
  const keychain = keychainFile || undefined;
  console.info(`  \u2022 notarizing  file=${basename(file)}`);
  run('/usr/bin/codesign', ['--sign', developerId(run, keychain), '--timestamp', ...(keychain ? ['--keychain', keychain] : []), file]);
  /** @type {{ status: string, id: string }} */
  const answer = JSON.parse(String(run(XCRUN, ['notarytool', 'submit', file, ...key, '--wait', '--output-format', 'json'])));
  if (answer.status !== 'Accepted') throw new Error(`Apple did not accept ${basename(file)}: ${answer.status}. Why: xcrun notarytool log ${answer.id}`);
  run(XCRUN, ['stapler', 'staple', file]);
}
