// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { useQuery } from '@tanstack/react-query';

import { act } from '@/projects/queries';
import { queryClient } from '@/remote/query';
import { useCapability, useConnection } from '@/store/connection';
import type { RemoteMethod } from '@axiboard/shared/remote/contract';
import type { InnerGraph, KnowledgeFolder, KnowledgeSettings, KnowledgeStatus } from '@axiboard/shared/remote/dto-review';

// The computer's Node Knowledge tab, for the phone (remote-knowledge.js on the
// desktop): its status, the read-only tools of codebase-memory-mcp on one of
// the project's attached folders, and the actions on them.

/** A graph question can take a while on a big repository. */
export const QUERY_TIMEOUT_MS = 90_000;
/** Linking the folders cross-repo scans them all. */
export const SLOW_TIMEOUT_MS = 10 * 60_000;

export type { InnerGraph, KnowledgeFolder, KnowledgeSettings, KnowledgeStatus };

/** Whether the computer has the Node Knowledge tab at all (a desktop older than it does not). */
export function useKnowledgeSupported(): boolean {
  return useCapability('knowledge-query');
}

export function useKnowledgeStatus(projectId: string | undefined, enabled = true) {
  const online = useConnection((s) => s.status.state === 'online');
  const supported = useKnowledgeSupported();
  return useQuery({
    queryKey: ['knowledge', projectId],
    queryFn: () => act<KnowledgeStatus>('get-knowledge-status', [projectId], { timeoutMs: QUERY_TIMEOUT_MS }),
    enabled: online && supported && enabled && !!projectId,
  });
}

/** One of codebase-memory-mcp's read-only tools on an attached folder. */
export function knowledgeQuery<T = any>(projectId: string, folder: string, tool: string, args: Record<string, unknown> = {}): Promise<T> {
  return act<T>('knowledge-query', [projectId, folder, tool, args], { timeoutMs: QUERY_TIMEOUT_MS });
}

/** A tool's answer, cached per project, folder, tool and arguments, and read again after the folder's graph moves. */
export function useKnowledgeQuery<T = any>(projectId: string, folder: string | null | undefined, tool: string, args: Record<string, unknown>, enabled = true) {
  const online = useConnection((s) => s.status.state === 'online');
  return useQuery({
    queryKey: ['knowledge-data', projectId, folder, tool, JSON.stringify(args)],
    queryFn: () => knowledgeQuery<T>(projectId, folder as string, tool, args),
    enabled: online && enabled && !!folder,
  });
}

/** The repositories inside a folder and where their code is (missing from older desktops: no query then). */
export function useKnowledgeModules(projectId: string, folder: string | null | undefined, enabled = true) {
  const online = useConnection((s) => s.status.state === 'online');
  const supported = useCapability('knowledge-modules');
  return useQuery({
    queryKey: ['knowledge-data', projectId, folder, 'modules'],
    queryFn: () => act<unknown>('knowledge-modules', [projectId, folder], { timeoutMs: QUERY_TIMEOUT_MS }),
    enabled: online && supported && enabled && !!folder,
  });
}

/** Read the project's status and its answers again (after an action, or knowledge-changed). */
export function reloadKnowledge(projectId?: string | null): Promise<void> {
  const status = projectId ? ['knowledge', projectId] : ['knowledge'];
  const data = projectId ? ['knowledge-data', projectId] : ['knowledge-data'];
  return Promise.all([queryClient.invalidateQueries({ queryKey: status }), queryClient.invalidateQueries({ queryKey: data })]).then(() => undefined);
}

/** An action on the computer, then the status read again. */
export async function knowledgeAction<T = any>(method: RemoteMethod, params: unknown[], options?: { timeoutMs?: number }): Promise<T> {
  const result = await act<T>(method, params, options);
  await reloadKnowledge(typeof params[0] === 'string' ? params[0] : null);
  return result;
}
