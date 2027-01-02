// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The CLIs the user added in Settings › CLIs › Other CLIs: their list, and a terminal of one, which is all Axiboard does
// with it.
//
//   const clis = useOtherClis();
//   await startOtherCli(deps, cli, { projectPath, projectId });   // views/sessions/session-actions.ts
import type { OtherCli } from '@axiboard/shared/other-cli';
import type { SavedCli } from '../../../../src/common/other-clis';
import type { ComputerParams } from '../../link/computer-methods';
import type { Link } from '../../link/link';
import { useLoaded } from '../../ui/hooks';
import type { Preferences } from '../../ui/preferences';
import { starting } from '../session-overview/holding';
import { rememberStart } from './start-again';

export const OTHER_EVENTS = ['other-clis-changed'] as const;

export const readOtherClis = (link: Link): Promise<SavedCli[]> => link.computer('get-other-clis');

/** None until they are read. */
export function useOtherClis(): readonly SavedCli[] {
  return useLoaded('other-clis', readOtherClis, OTHER_EVENTS).data ?? [];
}

export type OtherPlace = ComputerParams<'start-other-cli'>[1];

/** Opens one and answers its session; throws the engine's words when it does not start. */
export async function openOtherCli(link: Link, preferences: Preferences | undefined, { id, name }: OtherCli, place: OtherPlace): Promise<string> {
  const sessionId = await starting(link, async () => {
    const answer = await link.computer('start-other-cli', id, place);
    if ('error' in answer) throw new Error(answer.error);
    return answer.sessionId;
  });
  // Which CLI it ran, should it end before the lists have it. It is never started again by this.
  rememberStart(preferences, sessionId, { ...place, mode: 'new', runtime: 'terminal', otherCli: { id, name } });
  return sessionId;
}
