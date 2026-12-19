// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// openrouter-key.ts: the OpenRouter key in the app's settings, encrypted with the system keychain, never as text. It goes through
// the asynchronous safeStorage of Electron: the synchronous one freezes the whole app while macOS asks the user for the keychain,
// the asynchronous one lets the app go on and answers later. What the app shows of the key (is one saved) never decrypts it.
// A key saved by an earlier build with the synchronous calls is the same bytes: decryptStringAsync reads it.
import type { FactoryAnswer } from '../../common/ipc/factory-api';

/** What Electron's safeStorage gives, the asynchronous side of it. */
interface SafeStorageLike {
  isAsyncEncryptionAvailable(): Promise<boolean>;
  encryptStringAsync(text: string): Promise<Buffer>;
  decryptStringAsync(data: Buffer): Promise<{ result: string; shouldReEncrypt: boolean }>;
}

interface KeyDeps {
  getSetting: (key: string) => unknown;
  setSetting: (key: string, value: unknown) => void;
  /** Electron's safeStorage, got when it is first needed (a lazy require of electron where the app wires it). */
  safeStorage: () => SafeStorageLike;
  log: { warn: (...args: unknown[]) => void };
  now: () => number;
}

interface OpenRouterKey {
  /** The saved key, or null: nothing saved, or what is saved cannot be decrypted here. May wait for the keychain. */
  read: () => Promise<string | null>;
  /** Whether a key is saved, without decrypting it. */
  saved: () => boolean;
  /** Whether a key is saved that this computer has just failed to decrypt (another keychain, or a refusal). */
  unreadable: () => boolean;
  /** Saves the key (or forgets it with null); the answer comes when the keychain has answered. */
  set: (key: string | null) => Promise<FactoryAnswer>;
  /** The app is quitting: a save that is still waiting writes nothing. */
  stop: () => void;
}

/** The setting that holds the key of OpenRouter: the key encrypted and in base64, never the key itself. */
const KEY_SETTING = 'factoryOpenrouterKey';
/** A key is printable ASCII without spaces: it goes into an environment variable. */
const KEY_SHAPE = /^[\x21-\x7e]{16,300}$/;
/** A key that could not be decrypted is not tried again (and the keychain not asked again) before this. */
const RETRY_MS = 5 * 60 * 1000;
const NO_KEY: FactoryAnswer = { error: 'That is not an OpenRouter key: write it in full, 16 to 300 characters with no spaces.' };
const CANNOT: FactoryAnswer = { error: 'This computer cannot keep the key encrypted, so it is not saved.' };
const REFUSED: FactoryAnswer = { error: 'The key was not saved: the system keychain refused or failed. Try again and allow access when it asks.' };
const REPLACED: FactoryAnswer = { error: 'A newer save or Forget came first, so this key was not saved.' };
const CLOSING: FactoryAnswer = { error: 'The app was closing, so the key was not saved.' };

const messageOf = (error: unknown): string => (error instanceof Error ? error.message : String(error));

/** What the key store remembers between calls. */
interface State {
  /** What the last decryption of `saved` found; null for the key when it failed. */
  kept: { saved: string; key: string | null; at: number } | null;
  reading: { saved: string; promise: Promise<string | null> } | null;
  /** Counts the saves and the Forgets: a save that finds it changed while it waited is no longer the last word. */
  version: number;
  stopped: boolean;
}

const savedOf = (deps: KeyDeps): string | null => {
  const value = deps.getSetting(KEY_SETTING);
  return typeof value === 'string' ? value : null;
};

/** Seals the key again with what the keychain now prefers, unless the setting changed meanwhile (best effort). */
async function reseal(deps: KeyDeps, state: State, old: string, key: string): Promise<void> {
  try {
    const fresh = (await deps.safeStorage().encryptStringAsync(key)).toString('base64');
    if (state.stopped || savedOf(deps) !== old) return;
    deps.setSetting(KEY_SETTING, fresh);
    state.kept = { saved: fresh, key, at: deps.now() };
  } catch (error) {
    deps.log.warn('The OpenRouter key could not be sealed again:', messageOf(error).replaceAll(key, '[key]'));
  }
}

async function decrypt(deps: KeyDeps, state: State, value: string): Promise<string | null> {
  let key: string | null = null;
  try {
    const found = await deps.safeStorage().decryptStringAsync(Buffer.from(value, 'base64'));
    key = found.result === '' ? null : found.result;
    // A save or a Forget meanwhile made this value stale: it answers the read that asked, and is neither kept nor sealed again.
    if (key !== null && found.shouldReEncrypt && savedOf(deps) === value) void reseal(deps, state, value, key);
  } catch (error) {
    deps.log.warn('The OpenRouter key could not be decrypted:', messageOf(error));
  }
  if (savedOf(deps) === value) state.kept = { saved: value, key, at: deps.now() };
  return key;
}

/** The saved key: the one kept in memory, or the one the keychain gives (one question at a time). */
function read(deps: KeyDeps, state: State): Promise<string | null> {
  const value = savedOf(deps);
  if (value === null) return Promise.resolve(null);
  const { kept } = state;
  if (kept?.saved === value && (kept.key !== null || deps.now() - kept.at < RETRY_MS)) return Promise.resolve(kept.key);
  if (state.reading?.saved === value) return state.reading.promise;
  const promise = decrypt(deps, state, value).finally(() => { if (state.reading?.promise === promise) state.reading = null; });
  state.reading = { saved: value, promise };
  return promise;
}

/** Encrypts and saves a key that has the right shape; `mine` is the version of this save. */
async function seal(deps: KeyDeps, state: State, key: string, mine: number): Promise<FactoryAnswer> {
  try {
    const storage = deps.safeStorage();
    if (!(await storage.isAsyncEncryptionAvailable())) return CANNOT;
    const value = (await storage.encryptStringAsync(key)).toString('base64');
    if (state.stopped) return CLOSING;
    if (mine !== state.version) return REPLACED;
    deps.setSetting(KEY_SETTING, value);
    state.kept = { saved: value, key, at: deps.now() };
    return { ok: true };
  } catch (error) {
    deps.log.warn('The OpenRouter key could not be saved:', messageOf(error).replaceAll(key, '[key]'));
    return REFUSED;
  }
}

async function set(deps: KeyDeps, state: State, key: string | null): Promise<FactoryAnswer> {
  if (key === null) {
    state.version += 1;
    deps.setSetting(KEY_SETTING, null);
    state.kept = null;
    return { ok: true };
  }
  const trimmed = key.trim();
  if (!KEY_SHAPE.test(trimmed)) return NO_KEY;
  state.version += 1;
  return seal(deps, state, trimmed, state.version);
}

/** The key of OpenRouter in the app's settings. */
function createOpenRouterKey(deps: KeyDeps): OpenRouterKey {
  const state: State = { kept: null, reading: null, version: 0, stopped: false };
  return {
    read: () => read(deps, state),
    saved: () => savedOf(deps) !== null,
    unreadable: () => {
      const value = savedOf(deps);
      return value !== null && state.kept?.saved === value && state.kept.key === null;
    },
    set: (key) => set(deps, state, key),
    stop: () => { state.stopped = true; },
  };
}

export { createOpenRouterKey };
export type { OpenRouterKey, SafeStorageLike };
