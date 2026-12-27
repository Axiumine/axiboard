// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The remote chosen for a repository that has several on GitHub or on GitLab. The computer keeps it, for its windows, every
// phone and the Overview, and uses it wherever a call names no remote. Here are only the choices made since this app last
// connected, on this phone or elsewhere: where there is none, a list says which remote it is of. An older computer keeps
// nothing, and then this app holds the choice while it runs.
import { useCallback } from 'react';
import { Alert } from 'react-native';

import { failureText } from '@/overview/failure-text';
import { useProjectUi, useProjectUiStore, type ProjectUi } from '@/projects/ui-store';
import { queryClient } from '@/remote/query';
import { hasCapability, onDesktopEvent, request, useConnection } from '@/store/connection';
import type { ChosenRemote } from '@axiboard/shared/remote/dto-overview';

const FIELDS = { github: 'pullRemotes', gitlab: 'gitlabRemotes' } as const satisfies Record<ChosenRemote['service'], keyof ProjectUi>;
/** As old as a list of the Git tab may be when the tab opens. */
const FIRST_AGE_MS = 60_000;

const keepsChoices = (): boolean => hasCapability(useConnection.getState().status, 'set-chosen-remote');

function note({ projectId, service, path, remote }: ChosenRemote): void {
  const { get, patch } = useProjectUiStore.getState();
  const field = FIELDS[service];
  patch(projectId, { [field]: { ...get(projectId)[field], [path]: remote } });
}

/** Takes a choice away, unless another was made meanwhile: without one, the lists are those of the remote the computer has. */
function forget({ projectId, service, path, remote }: ChosenRemote): void {
  const { get, patch } = useProjectUiStore.getState();
  const field = FIELDS[service];
  const { [path]: now, ...others } = get(projectId)[field] ?? {};
  if (now === remote) patch(projectId, { [field]: others });
}

/** Has the computer keep a choice. One that it did not take is not left here alone, where the Overview would be of another remote. */
async function keep(choice: ChosenRemote): Promise<void> {
  const answer = await request('set-chosen-remote', [choice]).catch((error: unknown) => ({ error: failureText(error) }));
  if (!('error' in answer)) return;
  forget(choice);
  Alert.alert('The remote was not changed', answer.error);
}

onDesktopEvent((event, args) => {
  if (event !== 'chosen-remote-changed') return;
  const [projectId, service, path, remote] = args as [string, ChosenRemote['service'], string, string];
  note({ projectId, service, path, remote });
});

// Another may have been chosen while this app was away.
useConnection.subscribe((now, before) => {
  if (now.status.state !== 'online' || before.status.state === 'online' || !keepsChoices()) return;
  useProjectUiStore.setState(({ byProject }) => ({
    byProject: Object.fromEntries(Object.entries(byProject).map(([id, ui]) => [id, ui.pullRemotes || ui.gitlabRemotes ? { ...ui, pullRemotes: undefined, gitlabRemotes: undefined } : ui])),
  }));
});

/** The choices known here, by the folder of the repository, and how to make one. */
export function useChosenRemotes(projectId: string, service: ChosenRemote['service']): [Record<string, string> | undefined, (folder: string, remote: string) => void] {
  const [remotes] = useProjectUi(projectId, (ui) => ui[FIELDS[service]]);
  const choose = useCallback(
    (path: string, remote: string) => {
      const choice: ChosenRemote = { projectId, service, path, remote };
      note(choice);
      if (keepsChoices()) void keep(choice);
    },
    [projectId, service],
  );
  return [remotes, choose];
}

/** For a list that the project's Overview shows too: the first time it is read, one the computer had a moment ago will do. */
export function firstAge(queryKey: readonly unknown[]): { maxAge?: number } {
  return keepsChoices() && queryClient.getQueryData(queryKey) === undefined ? { maxAge: FIRST_AGE_MS } : {};
}
