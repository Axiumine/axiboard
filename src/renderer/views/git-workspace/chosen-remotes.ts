// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The remote chosen for each repository that has several on GitHub or on GitLab. The main process keeps the choices
// (src/main/overview/remotes.ts), for every window, the phones and the Overview; the views read them from here at once.
// Until they are here a view names no remote, and the main process uses the chosen one.
import type { ChosenRemote, ForgeName } from '../../../../shared/src/remote/dto-overview';
import { optionalApi } from '../../state/optional-api';

/** Where a window kept GitHub's of a project before the main process did. */
export const prRemotesKey = (projectId: string): string => `pullRequests.remotes.${projectId}`;

const OLD_KEYS: readonly (readonly [prefix: string, service: ForgeName])[] = [
  [prRemotesKey(''), 'github'],
  ['axiboard.gitlab.remotes.', 'gitlab'],
];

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
  void optionalApi()
    ?.setChosenRemote?.(choice)
    .catch(() => {});
}

/** The choices of a project that a window kept in one of its old keys; none when they cannot be read. */
function choicesIn(saved: string, of: Pick<ChosenRemote, 'projectId' | 'service'>): ChosenRemote[] {
  try {
    const entries = Object.entries(JSON.parse(saved) as Record<string, unknown>);
    return entries.flatMap(([path, remote]) => (typeof remote === 'string' && remote ? [{ ...of, path, remote }] : []));
  } catch {
    return [];
  }
}

/** Hands over what this window kept by itself, once: what the main process took is not kept here any more. */
async function handOver(): Promise<void> {
  const set = optionalApi()?.setChosenRemote;
  if (!set) return;
  for (const [key, saved] of Object.entries<string>(localStorage)) {
    const old = OLD_KEYS.find(([prefix]) => key.startsWith(prefix));
    if (!old) continue;
    const [prefix, service] = old;
    const answers = await Promise.all(choicesIn(saved, { projectId: key.slice(prefix.length), service }).map((choice) => set(choice, true)));
    if (answers.every((answer) => 'ok' in answer)) localStorage.removeItem(key);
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
