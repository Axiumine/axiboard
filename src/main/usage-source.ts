// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// How the CLIs of the user are started to be asked how much of their plan is used (claude-usage.ts, codex-app-server.ts): in
// the user's shell, as their sessions are. Connected as the app starts (app/app-ipc-wiring.ts). Until then no CLI is
// started for it, nor by a test that did not mean to.
import { fieldsOf } from '../common/unknown-values';
import { isWslShell, resolveShell } from './shell-profiles';

interface UsageHost {
  getSetting: (key: 'global') => { shellProfile?: string | null } | null | undefined;
  /** The environment of a session's terminal. */
  env: NodeJS.ProcessEnv;
  /** Axiboard's own, which Codex is told. */
  version: string;
  log: { info: (line: string) => void };
}

export interface UsageSource extends Pick<UsageHost, 'env' | 'version'> {
  launch: () => { shell: string; extraArgs: string[] };
  /** Given what ends the reading that begins, for when the app quits. */
  onKill: (kill: () => void) => void;
}

/** Why there is no usage, in words of ours. */
export class NoUsage extends Error {}

/** The CLI answered, without the limits: it may have them a little later. */
export class NotThisTime extends NoUsage {}

let host: UsageHost | null = null;
/** Ends the last reading that began: one runs at a time (usage-cache.ts), and one that is over has nothing to end. */
let killLast: (() => void) | null = null;

export function connectUsageSource(connected: UsageHost): void {
  host = connected;
}

/** As the app quits: a CLI that does not answer would outlive it. No other begins. */
export function stopUsage(): void {
  host = null;
  killLast?.();
  killLast = null;
}

export function usageSource(): UsageSource {
  if (!host) throw new NoUsage('Axiboard is still starting.');
  const { getSetting, env, version } = host;
  return {
    env,
    version,
    onKill: (kill) => {
      killLast = kill;
    },
    launch: () => {
      const chosen = resolveShell(getSetting('global')?.shellProfile ?? 'auto');
      // One inside WSL has the CLIs of its own, and cannot be run out of sight.
      const { path, args = [] } = isWslShell(chosen.path) ? resolveShell('auto') : chosen;
      return { shell: path, extraArgs: [...args] };
    },
  };
}

/** The message in a line of what a CLI wrote, from where its first field starts: what the shell prints before it may not end its line. */
export function messageOfLine(line: string): Record<string, unknown> | null {
  const from = line.indexOf('{"');
  if (from < 0) return null;
  try {
    return fieldsOf(JSON.parse(line.slice(from)));
  } catch {
    return null;
  }
}

export function logUsage(line: string): void {
  host?.log.info(line);
}
