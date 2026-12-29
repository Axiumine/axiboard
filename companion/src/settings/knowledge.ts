// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { useQuery } from '@tanstack/react-query';

import { act } from '@/projects/queries';
import { queryClient } from '@/remote/query';
import type { KnowledgeBinary, KnowledgeConfig, KnowledgeKeyKind } from '@axiboard/shared/remote/dto-review';
import { useCapability, useConnection } from '@/store/connection';

// Node Knowledge's settings on the computer (main.js, through
// remote-settings.js): which codebase-memory-mcp it runs, and CBM's
// own settings, each saved as it changes. They are read when the tab opens and
// again on the computer's knowledge-changed without a project, which follows a
// change of the config or of the program made anywhere (store/connection,
// knowledgeChangedKeys); a save keeps the settings the computer answers with.

export type { KnowledgeBinary, KnowledgeConfig, KnowledgeKeyKind };

// store/connection invalidates both by these names (knowledgeChangedKeys).
const BINARY_KEY = ['knowledge-binary'];
const CONFIG_KEY = ['knowledge-config'];

/** The program's status; read again each time the tab opens (the latest version may arrive late). */
export function useKnowledgeBinary() {
  const online = useConnection((s) => s.status.state === 'online');
  const supported = useCapability('get-knowledge-binary');
  return useQuery({
    queryKey: BINARY_KEY,
    queryFn: async () => (await act<{ binary: KnowledgeBinary }>('get-knowledge-binary', [])).binary,
    enabled: online && supported,
    staleTime: 0,
    refetchOnMount: 'always',
  });
}

/** CBM's settings; only while the program is there and new enough (otherwise the computer refuses them). */
export function useKnowledgeConfig(enabled = true) {
  const online = useConnection((s) => s.status.state === 'online');
  const supported = useCapability('get-knowledge-config');
  return useQuery({
    queryKey: CONFIG_KEY,
    queryFn: () => act<KnowledgeConfig>('get-knowledge-config', []),
    enabled: online && supported && enabled,
    staleTime: 0,
    refetchOnMount: 'always',
  });
}

/** CBM's settings as last read, for a save that runs after an earlier one. */
export function currentKnowledgeConfig(): KnowledgeConfig | undefined {
  return queryClient.getQueryData<KnowledgeConfig>(CONFIG_KEY);
}

/**
 * Save one setting; throws the computer's reason when it refuses the value.
 * The computer answers with CBM's settings read after the save, which the tab
 * then shows and which are given back (null when it did not send them). They
 * are read again either way: the answer may be older than the one of another
 * setting saved meanwhile.
 */
export async function saveKnowledgeConfig(key: string, value: string): Promise<Record<string, string> | null> {
  const r = await act<Partial<KnowledgeConfig> & { error?: string }>('set-knowledge-config', [key, value]);
  if (!r || r.error) throw new Error(r?.error || 'Not saved');
  const answered = r.values && r.keys ? r.values : null;
  if (answered) queryClient.setQueryData<KnowledgeConfig>(CONFIG_KEY, { values: answered, keys: r.keys! });
  await queryClient.invalidateQueries({ queryKey: CONFIG_KEY });
  return answered;
}
