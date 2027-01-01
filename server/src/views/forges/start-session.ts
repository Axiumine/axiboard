// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Starting a session on an issue or a merge request, as the desktop's Start button: the New session form with the first
// message and the item the session is filed under (there the agent, the CLI and the track are chosen), "Build with the
// factory" for an issue it could take, and "Try with two agents…".
import { issueKeyOf } from '@axiboard/shared/factory-board-model';
import { isFullState } from '@axiboard/shared/factory-run-view';
import type { Link } from '../../link/link';
import type { Dialogs, Navigation } from '../../ui/contract';
import { accepted, attempt } from '../../ui/attempt';
import { plainText } from '../../ui/plain-text';
import { send } from '../factory/send';
import { VIEW_IDS } from '../links';

/** What a session is started on. */
export interface StartItem {
  /** The list its sessions are filed in (plan_links). */
  readonly kind: 'issues' | 'gitlab-issues' | 'gitlab-mrs';
  /** The name they are filed under: `owner/repo#12`, `group/project!3`. */
  readonly itemText: string;
  /** The first message. */
  readonly prompt: string;
  /** A GitHub issue of this repository, which the factory may build. */
  readonly factory?: { readonly folder: string; readonly number: number } | undefined;
}

export interface Starter {
  readonly link: Link;
  readonly dialogs: Dialogs;
  readonly navigation: Navigation;
  readonly projectId: string;
}

/** The factory's key of the issue, when it could take it up; null when it could not, or cannot be asked. */
async function factoryKey({ link, projectId }: Starter, factory: StartItem['factory']): Promise<string | null> {
  if (!factory || !link.has('get-factory-state')) return null;
  try {
    const state = accepted(await link.request('get-factory-state', projectId));
    if (!isFullState(state)) return null;
    const { enabled, defaultFolder = null, jobs } = state;
    return issueKeyOf({ enabled, defaultFolder, jobs }, factory.folder, factory.number);
  } catch {
    return null;
  }
}

function openForm({ navigation, projectId }: Starter, { kind, itemText, prompt }: StartItem): void {
  navigation.open(VIEW_IDS.newSession, { projectId, focusOn: { prompt, planFile: kind, planText: itemText } });
}

async function build({ link, dialogs, projectId }: Starter, key: string): Promise<void> {
  if (await attempt(dialogs, () => send(link, projectId, { op: 'enqueue', keys: [key] }))) dialogs.notice('Added to the factory’s queue.');
}

/** Offers what can be started on it; with the form alone, it opens at once. */
export async function startOn(starter: Starter, item: StartItem): Promise<void> {
  const { link, dialogs, navigation, projectId } = starter;
  const key = await factoryKey(starter, item.factory);
  const duel = link.has('start-agent-duel');
  if (key === null && !duel) {
    openForm(starter, item);
    return;
  }
  const chosen = await dialogs.pick({
    title: `Start a session on ${plainText(item.itemText)}`,
    choices: [...(key === null ? [] : [{ id: 'factory', title: 'Build with the factory' }]), { id: 'session', title: 'Start a session on this', detail: 'agent, CLI, track, first message' }, ...(duel ? [{ id: 'duel', title: 'Try with two agents…' }] : [])],
    // Not the factory's: a key and Enter start nothing by themselves.
    initial: 'session',
  });
  if (chosen === 'session') openForm(starter, item);
  else if (chosen === 'duel') navigation.open('agents.duel-start', { projectId, focusOn: { title: item.itemText, prompt: item.prompt } });
  else if (chosen === 'factory' && key !== null) await build(starter, key);
}
