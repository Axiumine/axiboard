// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// How the code graphs of a project are, as the Node Knowledge tab asks for it, for the sources that read them. The question
// goes to codebase-memory-mcp, which may take a while to start and to answer: who asks meanwhile waits for the same answer.
// A project that never used the tab asks nothing, as the question would start the program for it.
import type { KnSettings, KnStatus } from '../../common/ipc/knowledge-api';
import { fieldsOf, isRecord } from '../../common/unknown-values';
import type { Sink } from '../broadcast';
import { checked, SourceError } from './reading';

export const GRAPHS_CHANGED = 'knowledge-changed';

export interface GraphStatus {
  /** Null for a project that never used the code graph. */
  of: (projectId: string) => Promise<KnStatus | null>;
  /** Every event of the app comes here, before the hub hears it. */
  hear: Sink;
}

/** Calls the handler of a channel, however long it takes. */
type Ask = (channel: string, ...args: unknown[]) => unknown;

const hasAny = (value: unknown): boolean => isRecord(value) && Object.keys(value).length > 0;

/** The answer; it throws when the program did not answer, which the tab says over the folders it knows. */
function statusIn(answer: unknown): KnStatus {
  const { client, error } = fieldsOf(answer);
  const { halted, error: why } = fieldsOf(client);
  if (halted === true) throw new SourceError(['codebase-memory-mcp keeps stopping: it can be started again in Node Knowledge.', typeof why === 'string' ? why : ''].filter(Boolean).join(' '));
  checked(answer);
  if (error || !isRecord(answer)) throw new SourceError('The computer did not say how the code graphs are.');
  return answer;
}

export function createGraphStatus(ask: Ask): GraphStatus {
  const asked = new Map<string, Promise<KnStatus>>();
  /** The projects with a folder indexed since the app started: a first index is not in the settings until it ends. */
  const indexed = new Set<string>();

  async function isUsed(projectId: string): Promise<boolean> {
    if (indexed.has(projectId)) return true;
    const { settings } = fieldsOf(checked(await ask('get-knowledge-settings', projectId)));
    const { enabled, names, indexed: withGraph } = fieldsOf(settings) as KnSettings;
    return enabled === true || hasAny(names) || hasAny(withGraph);
  }

  function statusOf(projectId: string): Promise<KnStatus> {
    const answer = (async () => statusIn(await ask('get-knowledge-status', projectId)))();
    asked.set(projectId, answer);
    const forget = (): void => {
      if (asked.get(projectId) === answer) asked.delete(projectId);
    };
    answer.then(forget, forget);
    return answer;
  }

  return {
    async of(projectId) {
      const inProgress = asked.get(projectId);
      if (inProgress) return inProgress;
      return (await isUsed(projectId)) ? (asked.get(projectId) ?? (await statusOf(projectId))) : null;
    },
    hear(channel, args) {
      if (channel !== GRAPHS_CHANGED) return;
      // What is being asked may be from before it.
      asked.clear();
      const { projectId, reason } = fieldsOf(args[0]);
      if (reason === 'job' && typeof projectId === 'string') indexed.add(projectId);
    },
  };
}
