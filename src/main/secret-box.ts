// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// secret-box.ts: where the app keeps its secrets (the tokens of the tunnels, the OpenRouter key, the keys of the paired computers
// of Axiboard Remote). A secret is sealed in one of two modes, and a sealed value says which one made it:
//
//   system  Electron's safeStorage: a key in the system keychain ('Axiboard Safe Storage' on a Mac), DPAPI, libsecret. The value
//           is safeStorage's own bytes in base64, with no prefix, as every earlier version wrote it. A Mac allows the key to an
//           app by its signature, so it asks for the login password once for each build signed ad hoc, and once for all the
//           builds of a team signed with a Developer ID.
//   tool    Mac only. A random 256-bit key of the app, in an entry of the login keychain made and read by Apple's own
//           /usr/bin/security (keychain-tool.ts): macOS never asks again, whatever build reads it. The value is
//           `tool1:` and the base64 of nonce (12 bytes), tag (16) and the ciphertext of AES-256-GCM, with a fresh nonce each.
//
// The build decides the mode it seals in (`secretModeFor`): 'system' for a build the release workflow made, 'tool' for any other
// build on a Mac, and 'system' on Windows and Linux. A value is read in the mode that sealed it, whatever the build's own mode;
// `open` says when it should be sealed again in the build's mode, and the caller does it when the read went well and the value
// is still what was read. A read that fails throws and leaves the value where it is.
//
// Every call is asynchronous: the main process never waits for the keychain. Axiboard Remote (companion/desktop) loads this file.
import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import { createToolKey, keychainEntry, runSecurity, type Run, type ToolKey } from './keychain-tool';

type SecretMode = 'system' | 'tool';

/** What Electron's safeStorage gives, the asynchronous side of it. */
interface SafeStorageLike {
  isAsyncEncryptionAvailable(): Promise<boolean>;
  encryptStringAsync(text: string): Promise<Buffer>;
  decryptStringAsync(data: Buffer): Promise<{ result: string; shouldReEncrypt: boolean }>;
}

/** A secret that was read: the text, and whether it should be sealed again (it was sealed in another mode, or the keychain says so). */
interface Opened {
  plain: string;
  reseal: boolean;
}

interface SecretBox {
  readonly mode: SecretMode;
  /** Whether this computer can keep a secret in this mode. Never asks the keychain anything. */
  available: () => Promise<boolean>;
  /** The sealed value of a secret, in the build's mode. */
  seal: (plain: string) => Promise<string>;
  /** The secret a value holds, read in the mode that sealed it. Throws when it cannot be read. */
  open: (stored: string) => Promise<Opened>;
}

interface BoxDeps {
  mode: SecretMode;
  /** Electron's safeStorage, got when it is first needed (a lazy require of electron where the app wires it). */
  safeStorage: () => SafeStorageLike;
  /** The key of the 'tool' mode; null where there is none (not a Mac). */
  toolKey: ToolKey | null;
  random: (size: number) => Buffer;
}

const TOOL_PREFIX = 'tool1:';
const NONCE_BYTES = 12;
const TAG_BYTES = 16;
const CIPHER = 'aes-256-gcm';
/** Ties a sealed value to this use of AES-GCM: a value of another kind does not open. */
const CONTEXT = Buffer.from('axiboard secret box 1');
const NO_TOOL = 'This secret was sealed with the key of a Mac, and this computer has none: save it again.';
const NOT_THIS_KEY = "This secret does not open with this app's key: it was sealed by another installation or another data folder. Save it again.";

/** 'system' when the release workflow made the build, or on a computer that is not a Mac; 'tool' for any other build on a Mac. */
function secretModeFor(platform: string, releaseBuild: boolean): SecretMode {
  return platform === 'darwin' && !releaseBuild ? 'tool' : 'system';
}

declare const __AXIBOARD_RELEASE_BUILD__: boolean | undefined;
/**
 * Whether the release workflow made this build. It is a constant written into the bundle when it is built (scripts/build-main.mjs,
 * companion/desktop/scripts/build.mjs, from AXIBOARD_RELEASE_BUILD=1): a variable of the environment at run time changes nothing.
 * Running from the source, with no bundle, it is false.
 */
function isReleaseBuild(): boolean {
  return typeof __AXIBOARD_RELEASE_BUILD__ !== 'undefined' && __AXIBOARD_RELEASE_BUILD__;
}

function sealWithTool(key: Buffer, plain: string, random: (size: number) => Buffer): string {
  const nonce = random(NONCE_BYTES);
  const cipher = createCipheriv(CIPHER, key, nonce);
  cipher.setAAD(CONTEXT);
  const body = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]);
  return TOOL_PREFIX + Buffer.concat([nonce, cipher.getAuthTag(), body]).toString('base64');
}

function openWithTool(key: Buffer, stored: string): string {
  const bytes = Buffer.from(stored.slice(TOOL_PREFIX.length), 'base64');
  try {
    const decipher = createDecipheriv(CIPHER, key, bytes.subarray(0, NONCE_BYTES), { authTagLength: TAG_BYTES });
    decipher.setAAD(CONTEXT);
    decipher.setAuthTag(bytes.subarray(NONCE_BYTES, NONCE_BYTES + TAG_BYTES));
    return Buffer.concat([decipher.update(bytes.subarray(NONCE_BYTES + TAG_BYTES)), decipher.final()]).toString('utf8');
  } catch {
    throw new Error(NOT_THIS_KEY);
  }
}

/** A box of the given mode. */
function createSecretBox({ mode, safeStorage, toolKey, random }: BoxDeps): SecretBox {
  function tool(): ToolKey {
    if (toolKey === null) throw new Error(NO_TOOL);
    return toolKey;
  }
  async function open(stored: string): Promise<Opened> {
    if (stored.startsWith(TOOL_PREFIX)) return { plain: openWithTool(await tool().get(false), stored), reseal: mode !== 'tool' };
    const found = await safeStorage().decryptStringAsync(Buffer.from(stored, 'base64'));
    return { plain: found.result, reseal: mode !== 'system' || found.shouldReEncrypt };
  }
  async function seal(plain: string): Promise<string> {
    if (mode === 'tool') return sealWithTool(await tool().get(true), plain, random);
    return (await safeStorage().encryptStringAsync(plain)).toString('base64');
  }
  return {
    mode,
    available: async () => (mode === 'tool' ? toolKey !== null : safeStorage().isAsyncEncryptionAvailable()),
    seal,
    open,
  };
}

interface BoxSetup {
  /** The name of the app's key in the keychain ('Axiboard secret key'). */
  service: string;
  /** AXIBOARD_DATA_DIR (or the Remote app's): a data folder of its own has an entry of its own. */
  dataDir: string | undefined;
  /** The folder the app uses when the variable is not set: naming it in the variable changes nothing. */
  defaultDataDir?: string;
  releaseBuild: boolean;
  platform: string;
  safeStorage: () => SafeStorageLike;
  /** The tool of the keychain; the real one when it is not given. */
  run?: Run;
}

/** The box of an app: the mode its build asks for on this computer, with the key of its data folder. */
function createSecretBoxFor({ service, dataDir, defaultDataDir, releaseBuild, platform, safeStorage, run = runSecurity }: BoxSetup): SecretBox {
  const mode = secretModeFor(platform, releaseBuild);
  const toolKey = platform === 'darwin' ? createToolKey({ run, random: randomBytes, entry: keychainEntry(service, dataDir, defaultDataDir) }) : null;
  return createSecretBox({ mode, safeStorage, toolKey, random: randomBytes });
}

export { createSecretBox, createSecretBoxFor, isReleaseBuild, secretModeFor };
export type { BoxSetup, Opened, SafeStorageLike, SecretBox, SecretMode };
