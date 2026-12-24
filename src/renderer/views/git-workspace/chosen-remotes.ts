// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The remote chosen for each repository that has several on GitHub or on GitLab. The main process keeps the choices
// (src/main/overview/remotes.ts), for every window, the phones and the Overview; the views read them from here at once.
// Until they are here a view names no remote, and the main process uses the chosen one.
import type { ChosenRemote, ForgeName } from '../../../../shared/src/remote/dto-overview';
import { optionalApi } from '../../state/optional-api';

/** Where a window kept GitHub's of a project before the main process did. */
export const prRemotesKey = (projectId: string): string => `pullRequests.remotes.${projectId}`;

const OLD_KEYS: readonly (readonly [prefix: string, service: ForgeName])[] = [[prRemotesKey(''), 'github'], ['axiboard.gitlab.remotes.', 'gitlab']];

const chosen = new Map<string, string>();
const keyOf = (service: ForgeName, projectId: string, path: string): string => [service, projectId, path].join('\n');

export const chosenRemote = (service: ForgeName, projectId: string, path: string): string | null => chosen.get(keyOf(service, projectId, path)) ?? null;

/** Another one was chosen, here or elsewhere. */
export function noteRemote({ service, projectId, path, remote }: ChosenRemote): void {
  chosen.set(keyOf(service, projectId, path), remote);
}

export function chooseRemote(choice: ChosenRemote): void {
  noteRemote(choice);
  // One that cannot be kept holds in this window, until it is closed.
  void optionalApi()?.setChosenRemote?.(choice).catch(() => {});
}

function choicesAt(key: string): ChosenRemote[] {
  const [prefix, service] = OLD_KEYS.find(([start]) => key.startsWith(start)) ?? [];
  if (prefix === undefined || service === undefined) return [];
  try {
    const saved = Object.entries(JSON.parse(localStorage.getItem(key) ?? '{}') as Record<string, unknown>);
    return saved.flatMap(([path, remote]) => (typeof remote === 'string' && remote ? [{ projectId: key.slice(prefix.length), service, path, remote }] : []));
  } catch {
    return [];
  }
}

/** Hands over what this window kept by itself, once: what the main process took is not kept here any more. */
async function handOver(): Promise<void> {
  const set = optionalApi()?.setChosenRemote;
  if (!set) return;
  const keys = Object.keys(localStorage).filter(key => OLD_KEYS.some(([prefix]) => key.startsWith(prefix)));
  for (const key of keys) {
    const answers = await Promise.all(choicesAt(key).map(choice => set(choice, true)));
    if (answers.every(answer => 'ok' in answer)) localStorage.removeItem(key);
  }
}

/** Reads the choices as the window opens. A failure leaves the old ones where they are, for the next time. */
export async function loadChosenRemotes(): Promise<void> {
  try {
    await handOver();
  } finally {
    const known = await optionalApi()?.getChosenRemotes?.();
    if (Array.isArray(known)) known.forEach(noteRemote);
  }
}
