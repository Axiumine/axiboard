// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the Import page reads and makes: one thing at a time, and only what is shown is imported.

import { useEffect, useRef, useState } from 'react';

import { askAgents, readAgentsAgain, type AgentMethod } from '@/agents/api';
import type { Params } from '@axiboard/shared/remote/contract';
import type { AgentImportPreview } from '@axiboard/shared/remote/dto-agents-package';

/** A folder may hold many files, and a drive may be slow to answer. */
const TIMEOUT = { timeoutMs: 120_000 };

export function useImport() {
  const [preview, setPreview] = useState<AgentImportPreview | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const working = useRef(false);
  // A page that was left is not replaced by the agent's.
  const here = useRef(true);
  useEffect(() => {
    here.current = true;
    return () => {
      here.current = false;
    };
  }, []);
  /** A second tap while one is on its way does nothing. */
  const once = async <T>(run: () => Promise<T>): Promise<T | null> => {
    if (working.current) return null;
    working.current = true;
    setBusy(true);
    setError('');
    try {
      return await run();
    } catch (failed) {
      setError(failed instanceof Error ? failed.message : String(failed));
      return null;
    } finally {
      working.current = false;
      setBusy(false);
    }
  };
  const ask = <M extends AgentMethod>(method: M, params: Params<M>) => askAgents(method, params, TIMEOUT);
  const show = async (run: () => Promise<AgentImportPreview | null>) => {
    const read = await once(run);
    if (read) setPreview(read);
  };
  return {
    preview,
    error,
    busy,
    fromPath: (kind: 'folder' | 'file', path: string) => show(() => ask('read-agent-import', [{ kind, path }])),
    fromText: (pick: () => Promise<{ name: string; text: string } | null>) =>
      show(async () => {
        const file = await pick();
        return file ? ask('read-agent-import-text', [file]) : null;
      }),
    listed: (path: string) => show(() => ask('read-importable-subagent', [path])),
    back: () => {
      setError('');
      setPreview(null);
    },
    /**
     * The new agent's id; null when the computer refused, or the page was left. `asItWas` is sent only when asked: an older
     * computer takes the token alone.
     */
    make: (token: string, asItWas: boolean) =>
      once(async () => {
        const made = await ask('import-agent', asItWas ? [token, true] : [token]);
        readAgentsAgain();
        return here.current ? made.id : null;
      }),
  };
}

export type ImportReader = ReturnType<typeof useImport>;
