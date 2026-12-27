// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// factory-opencode.ts: OpenCode as a provider of the factory's stages, put together from what the app has: the runner for
// createAgentRunner (opencode-runner.ts), OpenRouter's model list (kept in the data folder) and the quota of the key, the key
// itself (kept sealed by the app's secret box in its settings, passed to a run only in its environment, never sent back
// to a page or a phone) and what the settings show of this computer (is OpenCode there, which version, is a key saved).
// Everything the app owns is handed in: main.ts is not touched, and the wiring decides where the stores come from.

import { execFile } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { ProviderStatus } from '../../common/factory/types';
import type { FactoryAnswer, FactoryModels } from '../../common/ipc/factory-api';
import type { StageRunner } from '../factory/agent-stage';
import { scanFolder } from '../factory/opencode-folder';
import { leaseKey } from '../factory/opencode-proxy';
import type { Forward } from '../factory/opencode-proxy';
import { runOpenCodeStage } from '../factory/opencode-runner';
import { createOpenRouterKey } from '../factory/openrouter-key';
import { createOpenRouterModels } from '../factory/openrouter-models';
import type { ModelsDeps } from '../factory/openrouter-models';
import { createOpenRouterQuota } from '../factory/openrouter-quota';
import type { OpenRouterPause } from '../factory/openrouter-quota';
import type { SecretBox } from '../secret-box';
import type { ShellResult, ShellRun } from '../shell-run';

interface OpenCodeServiceDeps {
  /** The app's data folder. */
  dataDir: string;
  /** Whether any project offers OpenCode (experimental, off by default): while none does, nothing here starts a process, reads a key or makes a request. */
  offered: () => boolean;
  getSetting: (key: string) => unknown;
  setSetting: (key: string, value: unknown) => void;
  /** The app's secret box, got when it is first needed (a lazy require of electron where the app wires it). */
  secrets: () => SecretBox;
  fetch: ModelsDeps['fetch'];
  /** How the builder's proxy reaches OpenRouter; the global fetch when left out. The app gives systemFetch. */
  forward?: Forward;
  runShell: (spec: ShellRun) => Promise<ShellResult>;
  findBinary: (name: string, options: { pathEnv: string }) => string | null;
  env: NodeJS.ProcessEnv;
  home: string;
  now: () => Date;
  newId: () => string;
  appendLog: (file: string, text: string) => void;
  log: { warn: (...args: unknown[]) => void };
  /** The version a program says it is, or null (opencode-version below). */
  version?: (binary: string, env: NodeJS.ProcessEnv) => Promise<string | null>;
  /** OpenCode's provider said it takes no requests for a while: the quota gate can pause OpenCode until then. */
  onLimit?: (info: { kind: 'quota' | 'rate'; retryAfterMs: number | null }) => void;
}

const HOME_BINS = ['.opencode/bin', '.local/bin', '.bun/bin', '.npm-global/bin', '.volta/bin'];
const VERSION_MS = 10 * 60 * 1000;
const VERSION_TIMEOUT_MS = 5000;
const NOT_OFFERED = { error: 'OpenCode is not offered in any project.' };
/** What the settings show while OpenCode is off: nothing is looked for, probed or decrypted. */
const OFF_STATUS: Pick<ProviderStatus, 'opencode' | 'openrouterKey'> = { opencode: { available: false, version: null }, openrouterKey: false };

/** The version a program prints for `--version` (its first x.y.z), or null. */
function probeVersion(binary: string, env: NodeJS.ProcessEnv): Promise<string | null> {
  return new Promise((resolve) => {
    execFile(binary, ['--version'], { timeout: VERSION_TIMEOUT_MS, env }, (error, stdout) => {
      resolve(error === null ? (/\d{1,6}\.\d{1,6}\.\d{1,6}/.exec(stdout)?.[0] ?? null) : null);
    });
  });
}

/**
 * Electron's fetch, which follows the proxy of the system as the other programs of the computer do (Node's own ignores it).
 * Electron is read at the first request: tests load this module without it.
 */
const systemFetch: Forward = (url, init) => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports -- lazy: Electron is not there when a test loads this module
  const { net } = require('electron') as typeof import('electron');
  return net.fetch(url, init);
};

/** A folder for one run: its own database goes there. */
const SCRATCH = {
  make: (): string => fs.mkdtempSync(path.join(os.tmpdir(), 'axiboard-opencode-')),
  remove: (dir: string): void => fs.rmSync(dir, { recursive: true, force: true }),
};

/** Where `opencode` is, or null: the app's PATH, then the folders its own installer goes to. */
function findOpenCode(deps: Pick<OpenCodeServiceDeps, 'env' | 'home' | 'findBinary'>): string | null {
  const dirs = [deps.env.PATH ?? '', ...HOME_BINS.map((bin) => path.join(deps.home, bin))];
  return deps.findBinary('opencode', { pathEnv: dirs.filter((dir) => dir !== '').join(path.delimiter) });
}

/** The version of OpenCode, asked at most once in ten minutes: the answer shows in the next call. */
function createVersionCache(deps: Pick<OpenCodeServiceDeps, 'version' | 'env' | 'now'>): { current: () => string | null; refresh: (binary: string) => void } {
  const probe = deps.version ?? probeVersion;
  let version: { at: number; value: string | null } | null = null;
  let probing = false;
  return {
    current: () => version?.value ?? null,
    refresh(binary) {
      const at = deps.now().getTime();
      if (probing || (version !== null && at - version.at < VERSION_MS)) return;
      probing = true;
      probe(binary, deps.env)
        .then((value) => {
          version = { at, value };
        })
        .catch(() => {
          version = { at, value: null };
        })
        .finally(() => {
          probing = false;
        });
    },
  };
}

function createOpenCodeService(deps: OpenCodeServiceDeps) {
  const key = createOpenRouterKey({ getSetting: deps.getSetting, setSetting: deps.setSetting, secrets: deps.secrets, log: deps.log, now: () => deps.now().getTime() });
  const versions = createVersionCache(deps);
  const clock = (): number => deps.now().getTime();
  const quota = createOpenRouterQuota({ fetch: deps.fetch, key: key.read, now: clock });
  const models = createOpenRouterModels({ fetch: deps.fetch, file: path.join(deps.dataDir, 'factory', 'openrouter-models.json'), now: clock });

  const runner: StageRunner = (spec) =>
    runOpenCodeStage(spec, {
      run: deps.runShell,
      binary: () => findOpenCode(deps) ?? 'opencode',
      appendLog: deps.appendLog,
      apiKey: key.read,
      keyUnreadable: key.unreadable,
      inspect: (cwd, allowed) => scanFolder(cwd, allowed),
      scratch: SCRATCH,
      lease: (secret, model) => leaseKey(secret, model, deps.forward),
      newId: () => deps.newId().replaceAll('-', '').slice(0, 26),
      now: clock,
      ...(deps.onLimit === undefined ? {} : { onLimit: deps.onLimit }),
    });

  /** What the settings show about OpenCode on this computer; the version fills in a moment after the first call. */
  function status(): Pick<ProviderStatus, 'opencode' | 'openrouterKey' | 'openrouterKeyUnreadable'> {
    if (!deps.offered()) return OFF_STATUS;
    const binary = findOpenCode(deps);
    if (binary !== null) versions.refresh(binary);
    const unreadable = key.unreadable() ? { openrouterKeyUnreadable: true } : {};
    return { opencode: { available: binary !== null, version: binary === null ? null : versions.current() }, openrouterKey: key.saved(), ...unreadable };
  }

  return {
    runner,
    models: (options: { refresh?: boolean }): Promise<FactoryModels | { error: string }> => (deps.offered() ? models.list(options) : Promise.resolve(NOT_OFFERED)),
    /** A key is saved only while a project offers OpenCode; forgetting one is always allowed. */
    setKey: (value: string | null): Promise<FactoryAnswer> => (value !== null && !deps.offered() ? Promise.resolve(NOT_OFFERED) : key.set(value)),
    /** The app is quitting: a key that is still waiting for the keychain is not saved. */
    stop: key.stop,
    status,
    /** Why OpenCode should not start a stage on this model now (the key's spending limit, or the free requests of the day), or null. */
    pause: (usesFreeModel: boolean): Promise<OpenRouterPause | null> => (deps.offered() ? quota.pause(usesFreeModel) : Promise.resolve(null)),
  };
}

export { createOpenCodeService, findOpenCode, probeVersion, systemFetch };
export type { OpenCodeServiceDeps };
