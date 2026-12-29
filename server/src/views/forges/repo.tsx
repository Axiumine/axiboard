// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Which repository of a project a forge view reads: the ones of that service, the folder asked for first, chosen with
// `p` when there are several. The remote is the computer's chosen one until `o` picks another.
import { useEffect, useState, type ReactNode } from 'react';
import { noForgeText } from '@axiboard/shared/git-views';
import type { RepoRef } from '@axiboard/shared/issues-model';
import type { ForgesAnswer } from '@axiboard/shared/remote/dto-issues';
import type { GitHubRemote } from '@axiboard/shared/remote/dto-review';
import type { ViewTarget } from '../../ui/contract';
import { useKeys, useLoaded, useShell } from '../../ui/hooks';
import { Message, State } from '../../ui/kit';
import { useEvery } from './hooks';
import { answered, folderName } from './text';

export type Service = 'github' | 'gitlab';

const NAMES: Record<Service, string> = { github: 'GitHub', gitlab: 'GitLab' };
/** glab has not said yet which hosts are GitLab servers: asked again this soon. */
const ASK_AGAIN_MS = 3000;

/** A repository's options as the methods take them: the remote is left out while it is the computer's choice. */
export const withRemote = <T extends object>(ref: RepoRef, extra: T): T & { remote?: string } => (ref.remote ? { remote: ref.remote, ...extra } : extra);

/** The repositories of the project that are on a service, and why there is none. */
function reposOf(answer: ForgesAnswer, service: Service): { folders: string[]; why: string } {
  const repositories = answer.repositories ?? [];
  const folders = repositories.filter((repo) => repo[service]).map((repo) => repo.path);
  if (service === 'github') return { folders, why: 'No repository of this project has a GitHub remote.' };
  const { text, command } = noForgeText(repositories.flatMap((repo) => repo.otherHosts));
  return { folders, why: command ? `${text} "${command}", then press r.` : 'No repository of this project has a GitLab remote.' };
}

export interface RepoViewProps {
  readonly target: ViewTarget;
  readonly focused: boolean;
}

/** The repository on screen and its choices. */
export interface Repo {
  readonly ref: RepoRef;
  readonly folders: readonly string[];
  /** Keeps the remotes the last answer named, for `o`. */
  readonly offerRemotes: (remotes: readonly GitHubRemote[] | undefined, current: string | undefined) => void;
}

interface RepoKeys {
  readonly folders: readonly string[];
  readonly ref: RepoRef;
  readonly remotes: readonly GitHubRemote[];
  readonly choose: (folder: string, remote?: string) => void;
}

function useRepoKeys(focused: boolean, { folders, ref, remotes, choose }: RepoKeys): void {
  const { dialogs } = useShell();
  const pickFolder = async (): Promise<void> => {
    const chosen = await dialogs.pick({ title: 'Repository', choices: folders.map((path) => ({ id: path, title: folderName(path), detail: path })), initial: ref.folder });
    if (chosen !== null) choose(chosen);
  };
  const pickRemote = async (): Promise<void> => {
    const chosen = await dialogs.pick({ title: 'Remote', choices: remotes.map((remote) => ({ id: remote.name, title: remote.name, detail: `${remote.host}/${remote.slug}` })) });
    if (chosen !== null) choose(ref.folder, chosen);
  };
  useKeys(focused, [...(folders.length > 1 ? [{ key: 'p', label: 'repository', run: () => void pickFolder() }] : []), ...(remotes.length > 1 ? [{ key: 'o', label: 'remote', run: () => void pickRemote() }] : [])]);
}

interface ChosenProps extends RepoViewProps {
  readonly folders: readonly string[];
  readonly children: (repo: Repo) => ReactNode;
}

/** Says which remotes an answer named, so that `o` can offer them. */
export function useRemotes(repo: Repo, answer: { remotes?: GitHubRemote[] | undefined; remote?: string | undefined } | undefined): void {
  useEffect(() => {
    if (answer) repo.offerRemotes(answer.remotes, answer.remote);
  }, [answer]); // eslint-disable-line react-hooks/exhaustive-deps -- the repository is the same while the answer is
}

/** The chosen repository over what the view draws of it. */
function Chosen({ target, focused, folders, children }: ChosenProps): ReactNode {
  const [choice, setChoice] = useState<{ folder: string | undefined; remote: string | undefined }>({ folder: target.folder, remote: undefined });
  const [remotes, setRemotes] = useState<{ list: readonly GitHubRemote[]; current: string | undefined }>({ list: [], current: undefined });
  const folder = choice.folder && folders.includes(choice.folder) ? choice.folder : (folders[0] ?? '');
  const ref: RepoRef = { projectId: target.projectId ?? '', folder, remote: choice.remote };
  useRepoKeys(focused, { folders, ref, remotes: remotes.list, choose: (next, remote) => setChoice({ folder: next, remote }) });
  const offerRemotes = (list: readonly GitHubRemote[] = [], current?: string): void => {
    if (current !== remotes.current || list.length !== remotes.list.length) setRemotes({ list, current });
  };
  const named = [folders.length > 1 ? folderName(folder) : '', remotes.list.length > 1 ? `remote ${remotes.current ?? ''}` : ''].filter(Boolean).join(' · ');
  return (
    <box flexDirection="column" flexGrow={1} flexShrink={1} flexBasis={0} minHeight={1}>
      {named ? <Message text={named} /> : null}
      <box key={`${folder}\n${choice.remote ?? ''}`} flexDirection="column" flexGrow={1} flexShrink={1} flexBasis={0} minHeight={1}>
        {children({ ref, folders, offerRemotes })}
      </box>
    </box>
  );
}

/** Reads which repositories of the project are on `service` and draws the view of the chosen one, or says why none is. */
export function RepoGate({ target, focused, service, children }: Readonly<RepoViewProps & { readonly service: Service; readonly children: (repo: Repo) => ReactNode }>): ReactNode {
  const projectId = target.projectId ?? '';
  const forges = useLoaded(`forges ${projectId}`, async (link) => answered(await link.request('get-project-forges', projectId), `${NAMES[service]} could not be read.`));
  const found = forges.data ? reposOf(forges.data, service) : null;
  const none = !!found && !found.folders.length;
  useEvery(forges.data?.isAsking ? ASK_AGAIN_MS : false, forges.reload);
  useKeys(focused && none, [{ key: 'r', label: 'read again', run: forges.reload }]);
  return (
    <State of={forges}>
      {() =>
        found && found.folders.length ? (
          <Chosen target={target} focused={focused} folders={found.folders}>
            {children}
          </Chosen>
        ) : (
          <Message text={found?.why ?? ''} />
        )
      }
    </State>
  );
}
