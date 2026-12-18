// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// provider-status.ts: what this computer has of Codex, kept where the engine can read it without waiting. The engine builds its
// state at once and often, and asking Codex for its version takes a moment: the first read starts the probe, a read that is
// older than a few minutes starts it again, and a probe that finds something new tells the tab to read the state again.
import type { ProviderStatus } from '../../common/factory/types';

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

function createCodexStatus(deps: ProviderStatusDeps): { get: () => CodexStatus } {
  let status: CodexStatus = CHECKING;
  let readAt: number | null = null;
  let probing = false;
  const settle = (found: CodexStatus): void => {
    const changed = JSON.stringify(found) !== JSON.stringify(status);
    status = found;
    if (changed) deps.onChange();
  };
  const refresh = (): void => {
    probing = true;
    readAt = deps.now();
    deps.probe().then(settle, (err: unknown) => {
      deps.log(`factory: codex: ${err instanceof Error ? err.message : String(err)}`);
    }).finally(() => { probing = false; });
  };
  return {
    get() {
      if (!probing && (readAt === null || deps.now() - readAt >= (deps.maxAgeMs ?? MAX_AGE_MS))) refresh();
      return status;
    },
  };
}

/** Why Codex may not be given stages on this computer, in words; null when it may. */
function codexProblem(status: CodexStatus | undefined): string | null {
  if (status?.supported === true) return null;
  return `Codex cannot run stages on this computer: ${status === undefined ? 'it has not been checked yet.' : (status.why ?? 'it is not ready.')}`;
}

export { codexProblem, createCodexStatus };
export type { CodexStatus };
