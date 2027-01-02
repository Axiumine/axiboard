// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { useQueries, useQuery } from '@tanstack/react-query';

import { act } from '@/projects/queries';
import { queryClient } from '@/remote/query';
import { useCapability, useConnection } from '@/store/connection';
import type { InstallationPart, InstallationRow } from '@axiboard/shared/installation';

// The check of the installation of the computer in use (remote-installation.ts), to read. The computer runs a few programs
// for it, so it is asked only once the section is opened, a part at a time.

const KEY = 'installation';
/** The computer checks a few parts at once, each with a limit of its own: the last ones wait for their turn. */
const PART_TIMEOUT_MS = 2 * 60_000;

/** Whether the computer can check itself (a desktop older than this cannot). */
export function useInstallationSupported(): boolean {
  return useCapability('check-installation-part');
}

/** A part, what the computer said of it last, and whether it is being asked now. */
export interface PartNow {
  part: InstallationPart;
  row: InstallationRow | undefined;
  isWaiting: boolean;
}

export interface InstallationNow {
  /** Undefined until the computer says what can be checked. */
  parts: PartNow[] | undefined;
  problem: string | undefined;
}

/** `only`: the parts to ask for, where not all of them are shown. */
export function useInstallation(isOpen: boolean, only?: readonly string[]): InstallationNow {
  const online = useConnection((s) => s.status.state === 'online');
  const enabled = isOpen && online;
  const listed = useQuery({ queryKey: [KEY, 'parts'], queryFn: () => act<InstallationPart[]>('get-installation-parts', []), enabled, retry: false });
  const wanted = listed.data?.filter(({ id }) => !only || only.includes(id));
  const answers = useQueries({
    queries: (wanted ?? []).map(({ id }) => ({
      queryKey: [KEY, 'part', id],
      queryFn: () => act<InstallationRow>('check-installation-part', [id], { timeoutMs: PART_TIMEOUT_MS }),
      enabled,
      retry: false,
    })),
  });
  return {
    parts: wanted?.map((part, at) => ({ part, row: answers[at]?.data, isWaiting: answers[at]?.isFetching === true })),
    problem: [listed, ...answers].find(({ error }) => error)?.error?.message,
  };
}

/** Asks for all of it again; what was said stays until the new answers. */
export const checkAgain = (): void => {
  void queryClient.invalidateQueries({ queryKey: [KEY] });
};
