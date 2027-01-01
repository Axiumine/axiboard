// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What was chosen for a project's views of a forge: the remote of each repository, as the computer keeps it for the
// window, the phones and this terminal, and the repositories shown last.
import { isList, isRecord } from '@axiboard/shared/is-record';
import { useState } from 'react';
import { useLoaded } from '../../ui/hooks';
import { preference, usePreference } from '../../ui/preferences';

export type Service = 'github' | 'gitlab';

type Shown = Readonly<Record<string, readonly string[]>>;

const isText = (value: unknown): value is string => typeof value === 'string';

function readShown(stored: unknown): Shown | undefined {
  if (!isRecord(stored)) return undefined;
  return Object.fromEntries(Object.entries(stored).flatMap(([key, list]) => (isList(list) ? [[key, list.filter(isText)]] : [])));
}

const SHOWN = preference<Shown>('forgeShown', {}, readShown);

export interface ShownAsked {
  /** The repositories of the project on the service. */
  readonly folders: readonly string[];
  /** The folder the view was opened for. */
  readonly asked: string | undefined;
  /** Under what the choice is remembered. */
  readonly key: string;
  /** The view takes more than one. */
  readonly several: boolean;
}

/** The repositories on screen: the one asked for, else those chosen last, else the first. */
export function useShownFolders({ folders, asked, key, several }: ShownAsked): readonly [shown: readonly string[], choose: (next: readonly string[]) => void] {
  const [last, setLast] = usePreference(SHOWN);
  const [picked, setPicked] = useState<readonly string[] | null>(asked && folders.includes(asked) ? [asked] : null);
  const wanted = picked ?? last[key] ?? [];
  const held = folders.filter((folder) => wanted.includes(folder));
  const all = held.length ? held : folders.slice(0, 1);
  const choose = (next: readonly string[]): void => {
    setPicked(next);
    setLast({ ...last, [key]: next });
  };
  return [several ? all : all.slice(0, 1), choose];
}

/** One object for "none", so that who watches it sees no change at each draw. */
const NONE: Readonly<Record<string, string>> = {};

/** The remote the computer keeps for each repository of a project; null while it is not read yet. */
export function useKeptRemotes(projectId: string, service: Service): Readonly<Record<string, string>> | null {
  const kept = useLoaded(
    `chosen-remotes ${projectId} ${service}`,
    async (link) => {
      const known = await link.computer('get-chosen-remotes');
      const mine = 'error' in known ? [] : known.filter((one) => one.projectId === projectId && one.service === service);
      return Object.fromEntries(mine.map((one) => [one.path, one.remote]));
    },
    ['chosen-remote-changed'],
  );
  if (kept.data) return kept.data;
  // Not readable: the views name no remote, as before.
  return kept.error === null ? null : NONE;
}
