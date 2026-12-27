// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// provider-status.ts: what this computer has of Codex, kept where the engine can read it without waiting. The engine builds its
// state at once and often, and asking Codex for its version takes a moment: the first read starts the probe, a read that is
// older than a few minutes starts it again, and a probe that finds something new tells the tab to read the state again.
import type { ProviderStatus } from '../../common/factory/types';
import type { AgentErrorKind } from './agent-stage';

type CodexStatus = ProviderStatus['codex'];

interface ProviderStatusDeps {
  probe: () => Promise<CodexStatus>;
  now: () => number;
  /** What the probe found is not what was there: the tab reads the state again. */
  onChange: () => void;
  /** A probe that fails is logged. */
  log: (message: string) => void;
  maxAgeMs?: number;
}

const MAX_AGE_MS = 2 * 60 * 1000;
const CHECKING: CodexStatus = { available: false, version: null, auth: null, supported: false, why: 'Checking Codex.' };

function createCodexStatus(deps: ProviderStatusDeps): { get: () => CodexStatus; ready: () => Promise<CodexStatus> } {
  let status: CodexStatus = CHECKING;
  let readAt: number | null = null;
  let probing = false;
  /** The probe that runs now, and whether one has ended (well or not) since the start. */
  let running: Promise<void> | null = null;
  let probed = false;
  const settle = (found: CodexStatus): void => {
    const changed = JSON.stringify(found) !== JSON.stringify(status);
    status = found;
    if (changed) deps.onChange();
  };
  const refresh = (): void => {
    probing = true;
    readAt = deps.now();
    running = deps
      .probe()
      .then(settle, (err: unknown) => {
        deps.log(`factory: codex: ${err instanceof Error ? err.message : String(err)}`);
      })
      .finally(() => {
        probing = false;
        probed = true;
      });
  };
  const get = (): CodexStatus => {
    if (!probing && (readAt === null || deps.now() - readAt >= (deps.maxAgeMs ?? MAX_AGE_MS))) refresh();
    return status;
  };
  return {
    get,
    /** The status for a stage that is about to start: the first probe is waited for, so a start-up read is never "checking". */
    async ready() {
      get();
      if (!probed) await running;
      return status;
    },
  };
}

/** Why Codex may not be given stages on this computer, in words; null when it may. */
function codexProblem(status: CodexStatus | undefined): string | null {
  if (status?.supported === true) return null;
  return `Codex cannot run stages on this computer: ${status === undefined ? 'it has not been checked yet.' : (status.why ?? 'it is not ready.')}`;
}

/**
 * What kind of failure a refusal is, so that the engine does the right thing with it: a Codex that is not signed in is a login to
 * renew (the provider pauses, no job fails), and a probe that has not answered yet is a passing fault (the stage tries again).
 */
function codexProblemKind(status: CodexStatus | undefined): AgentErrorKind {
  if (status === CHECKING) return 'transient';
  return status?.available === true && status.auth === null ? 'auth' : 'other';
}

export { codexProblem, codexProblemKind, createCodexStatus };
export type { CodexStatus };
