// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What runs on the repositories of a project for any window of the program (engine/git-running.ts): a commit or a push
// goes on when the view that started it is left, and the view that comes back shows it and can stop it.
import { isRecord } from '@axiboard/shared/is-record';
import type { GitEnded, GitRunning } from '../../link/link';
import { useEngineEvent, useLoaded } from '../../ui/hooks';
import { outputText, plainText } from '../../ui/plain-text';
import { lastLines } from './failure';

const LABELS: ReadonlyMap<string, string> = new Map([
  ['commitStaged', 'Commit'],
  ['pullCurrentBranch', 'Pull'],
  ['pullBranch', 'Pull'],
  ['pushBranch', 'Push'],
  ['fetchRemote', 'Fetch'],
  ['fetchAllRemotes', 'Fetch'],
  ['fetchIntoLocalBranch', 'Fetch'],
]);

/** What is said of an action by its id: 'cherryPickCommit' is "Cherry pick commit". */
function labelOfAction(actionId: string): string {
  const known = LABELS.get(actionId);
  if (known) return known;
  const words = actionId.replaceAll(/[A-Z]/g, (letter) => ` ${letter.toLowerCase()}`);
  return `${words.slice(0, 1).toUpperCase()}${words.slice(1)}`;
}

/** "Commit in app": the action and the folder of its repository. */
export const namedRun = ({ actionId, folder }: Pick<GitRunning, 'actionId' | 'folder'>): string => plainText(`${labelOfAction(actionId)} in ${folder.slice(folder.lastIndexOf('/') + 1)}`);

/** How one ended, for a window that did not start it. */
export const endedText = (ended: GitEnded): string => `${namedRun(ended)}: ${ended.error ? lastLines(outputText(ended.error)) : 'done'}`;

const isEnded = (value: unknown): value is GitEnded => isRecord(value) && typeof value['id'] === 'string' && typeof value['folder'] === 'string' && typeof value['actionId'] === 'string' && typeof value['error'] === 'string' && typeof value['mine'] === 'boolean';

/** Those of one project, null while they are not read yet. `onEnd` hears each of them that ends. */
export function useGitRunning(id: string, onEnd?: (ended: GitEnded) => void): readonly GitRunning[] | null {
  const read = useLoaded('git-running', async (link) => (await link.gitRunning?.()) ?? [], ['git-running-changed', 'git-graph-action-progress']);
  useEngineEvent(({ event, args }) => {
    const [ended] = args;
    if (event === 'git-running-changed' && isEnded(ended) && ended.id === id) onEnd?.(ended);
  });
  return read.data?.filter((run) => run.id === id) ?? null;
}
