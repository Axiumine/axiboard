// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Signs the Mac app (electron-builder's build.mac.sign, for each architecture).
//
// A release is signed with Axiboard's own certificate, so that macOS takes the next one as the same app: the updater can
// put it in place of the running one (src/main/app-updates.ts), and the permissions and the Keychain access given to the
// app stay. The certificate is self-signed, not Apple's: a first download is still asked about by Gatekeeper.
//
// electron-builder puts the certificate of CSC_LINK (a .p12 file, or its content in base64) and CSC_KEY_PASSWORD in a
// keychain of the build, but picks from it only certificates that the computer trusts: this one is picked here. Without
// CSC_LINK the app is signed ad hoc, as any build made from the source: it runs, and does not replace itself.
import { execFileSync } from 'node:child_process';
import { sign as signBundle } from '@electron/osx-sign';

/**
 * The SHA-1 fingerprint of the certificate, in the identity of every release: macOS refuses to update an installed app to
 * one signed with another. It changes only on purpose, and then every Mac installs that release by hand.
 */
export const CERTIFICATE = '1508338FE055DB3C4808007CBB3C5ABFC7D4F72D';

/** The Apple team whose Developer ID signs the versions after this one. */
export const NEXT_TEAM = '8WSJPMPR2V';
const APP_ID = 'com.axiumine.axiboard';

/**
 * What the app takes as its next version (its designated requirement, which the updater asks macOS about): one signed with
 * this certificate, or with a Developer ID of that team (the two fields are Apple's marks of one). So a Mac that has this
 * version goes to the first one signed with the Developer ID by itself.
 */
const REQUIREMENT =
  `=designated => identifier "${APP_ID}" and (certificate leaf = H"${CERTIFICATE}" or (anchor apple generic` +
  ' and certificate 1[field.1.2.840.113635.100.6.2.6] exists and certificate leaf[field.1.2.840.113635.100.6.1.13] exists' +
  ` and certificate leaf[subject.OU] = "${NEXT_TEAM}"))`;

/**
 * @param {import('@electron/osx-sign').SignOptions} options what electron-builder would sign with
 * @param {unknown} [_packager]
 * @param {{ run?: (file: string, args: string[]) => string | Buffer, signApp?: typeof signBundle }} [tools]
 * @returns {Promise<void>}
 */
export async function sign(options, _packager, { run = execFileSync, signApp = signBundle } = {}) {
  const { keychain } = options;
  if (keychain && !String(run('/usr/bin/security', ['find-identity', '-p', 'codesigning', keychain])).includes(CERTIFICATE)) {
    throw new Error(`CSC_LINK does not hold Axiboard's certificate (SHA-1 ${CERTIFICATE}): no installed app could be updated to this build.`);
  }
  if (!keychain) {
    await signApp(options);
    return;
  }
  const { app, optionsForFile } = options;
  await signApp({
    ...options,
    identity: CERTIFICATE,
    // The requirement is the app's own: the programs inside it have their names, and keep the one codesign gives them.
    optionsForFile: (file, about) => ({ ...optionsForFile?.(file, about), ...(file === app ? { requirements: REQUIREMENT } : {}) }),
  });
}
