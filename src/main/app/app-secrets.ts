// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// app-secrets.ts: the app's one secret box (secret-box.ts) for what it keeps sealed in its settings: the tokens of the tunnels and
// the OpenRouter key. Its mode is the build's, its key is that of the data folder (AXIBOARD_DATA_DIR, which the development app
// and a test package set, has a key of its own and never reads the installed app's). Electron is read when a secret is first
// sealed or opened, never at start-up: tests and workers load this module without it.
import * as os from 'node:os';
import * as path from 'node:path';
import { createSecretBoxFor, isReleaseBuild } from '../secret-box';
import type { SecretBox } from '../secret-box';

/** The name of the app's key in the keychain (Keychain Access shows it). */
const SERVICE = 'Axiboard secret key';

let box: SecretBox | null = null;

/** The app's secret box, made on first use. */
function appSecrets(): SecretBox {
  box ??= createSecretBoxFor({
    service: SERVICE,
    dataDir: process.env.AXIBOARD_DATA_DIR,
    defaultDataDir: path.join(os.homedir(), '.axiboard'),
    releaseBuild: isReleaseBuild(),
    platform: process.platform,
    // eslint-disable-next-line @typescript-eslint/no-require-imports -- lazy: Electron is not there when a worker or a test loads this module
    safeStorage: () => (require('electron') as typeof import('electron')).safeStorage,
  });
  return box;
}

export { appSecrets };
