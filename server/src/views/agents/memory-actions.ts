// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Writing, approving, verifying and deleting what an agent remembers.
import type { AgentMemory } from '@axiboard/shared/agent-knowledge';
import { MEMORY_WORDS, type MemoryFields } from '@axiboard/shared/agents-knowledge-memory';
import { attempt } from '../../ui/attempt';
import { plainText } from '../../ui/kit';
import { ask, request } from './data';
import type { AgentDeps } from './list-actions';

export type MemoryDeps = Pick<AgentDeps, 'link' | 'dialogs' | 'reload'>;

async function change(deps: MemoryDeps, work: () => Promise<unknown>): Promise<boolean> {
  const done = await attempt(deps.dialogs, work);
  deps.reload();
  return done;
}

/** A new entry, or other fields for one: of an entry in use, or of a proposal before it is accepted. */
export const saveMemory = (deps: MemoryDeps, agentId: string, fields: MemoryFields, entry?: AgentMemory): Promise<boolean> => change(deps, () => (entry ? ask(deps.link, 'change-agent-memory', entry.id, fields) : ask(deps.link, 'add-agent-memory', agentId, fields)));

export const pinMemory = (deps: MemoryDeps, entry: AgentMemory): Promise<boolean> => change(deps, () => ask(deps.link, 'change-agent-memory', entry.id, { pinned: !entry.pinned }));

const ACCEPT = { title: 'Accept this proposal?', text: 'It changes what every new session of the agent is given.', yes: 'Accept', allows: true };
const REJECT = { title: 'Reject this proposal?', text: 'The proposal is removed.', yes: 'Reject', danger: true };

/** False when the user says no, or the computer does. */
export async function decideMemory(deps: MemoryDeps, entry: AgentMemory, accept: boolean): Promise<boolean> {
  if (!(await deps.dialogs.confirm(accept ? ACCEPT : REJECT))) return false;
  return change(deps, () => ask(deps.link, 'decide-agent-memory', entry.id, accept));
}

export async function removeMemory(deps: MemoryDeps, entry: AgentMemory): Promise<void> {
  const text = `${plainText(entry.text)}\n\n${MEMORY_WORDS.deleteNote}`;
  if (!(await deps.dialogs.confirm({ title: MEMORY_WORDS.deleteTitle, text, yes: 'Delete', danger: true }))) return;
  await change(deps, () => ask(deps.link, 'remove-agent-memory', entry.id));
}

/** What it cites is looked at again; what is still missing is passed over only after a yes. */
export async function verifyMemory(deps: MemoryDeps, entry: AgentMemory): Promise<void> {
  await change(deps, async () => {
    const first = await request(deps.link, 'verify-agent-memory', entry.id, false);
    if (!first.stale) {
      deps.dialogs.notice('It holds again');
      return;
    }
    const yes = await deps.dialogs.confirm({ title: 'Still not valid', text: `Still ${plainText(first.stale)}.\n\n${MEMORY_WORDS.verifyNote}`, yes: 'Give it anyway', allows: true });
    if (yes) await request(deps.link, 'verify-agent-memory', entry.id, true);
  });
}
