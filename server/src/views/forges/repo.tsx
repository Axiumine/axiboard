// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Which repository of a project a forge view reads: the ones of that service, the folder asked for first, chosen with
// `p` when there are several. The remote is the computer's chosen one until `o` picks another, which the computer keeps.
// A GitLab view says first what stands in its way: glab missing or not signed in.
import { useEffect, useState, type ReactNode } from 'react';
import { noForgeText } from '@axiboard/shared/git-views';
import { statusProblem } from '@axiboard/shared/gitlab-model';
import type { RepoRef } from '@axiboard/shared/issues-model';
import type { ForgesAnswer } from '@axiboard/shared/remote/dto-issues';
import type { GitHubRemote } from '@axiboard/shared/remote/dto-review';
import type { ViewTarget } from '../../ui/contract';
import { messageOf, useKeys, useLoaded, useShell } from '../../ui/hooks';
import { Message, State } from '../../ui/kit';
import { useEvery } from './hooks';
import { answered, folderName } from './text';
import { projectOf } from '../../ui/target';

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
  /** The repository with its remote named: the one the last answer was read from, when the user picked none. */
  readonly pinned: RepoRef;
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
  readonly service: Service;
  readonly folders: readonly string[];
  readonly children: (repo: Repo) => ReactNode;
}

/**
 * A page of one item: it keeps the remote it was opened with, so that what it reads and does goes where it came from,
 * though another remote is chosen meanwhile (from a phone, say).
 */
export function Pinned({ of, children }: Readonly<{ of: RepoRef; children: (repo: RepoRef) => ReactNode }>): ReactNode {
  const [held] = useState(of);
  return children(held);
}

/** Says which remotes an answer named, so that `o` can offer them. */
export function useRemotes(repo: Repo, answer: { remotes?: GitHubRemote[] | undefined; remote?: string | undefined } | undefined): void {
  useEffect(() => {
    if (answer) repo.offerRemotes(answer.remotes, answer.remote);
  }, [answer]); // eslint-disable-line react-hooks/exhaustive-deps -- the repository is the same while the answer is
}

/** Has the computer keep the remote chosen for a repository, as a phone does: the desktop reads it then too. */
function useKeepRemote(projectId: string, service: Service): (path: string, remote: string) => void {
  const { link, dialogs } = useShell();
  return (path, remote) => {
    void link.request('set-chosen-remote', { projectId, service, path, remote }).then(
      (answer) => {
        if ('error' in answer) dialogs.notice(answer.error, 'error');
      },
      (error: unknown) => dialogs.notice(messageOf(error), 'error'),
    );
  };
}

/** What glab says stands in the way, with the command to run, in place of the lists. */
function GitlabStatus({ repo, focused, children }: Readonly<{ repo: RepoRef; focused: boolean; children: ReactNode }>): ReactNode {
  const status = useLoaded(`gitlab-status ${repo.folder} ${repo.remote ?? ''}`, (link) => link.request('get-gitlab-status', repo.projectId, repo.folder, withRemote(repo, {})));
  const problem = statusProblem(status.data);
  useKeys(focused && !!problem, [{ key: 'r', label: 'read again', run: status.reload }]);
  if (!problem) return children;
  return (
    <>
      <Message text={problem.title} tone="warning" />
      <Message text={problem.text} />
      <Message text="Then press r." />
    </>
  );
}

/** What is over the view when there is a choice: the repository, the remote. */
function heading(folders: readonly string[], folder: string, remotes: { list: readonly GitHubRemote[]; current: string | undefined }): string {
  const repository = folders.length > 1 ? folderName(folder) : '';
  const remote = remotes.list.length > 1 ? `remote ${remotes.current ?? ''}` : '';
  return [repository, remote].filter(Boolean).join(' · ');
}

/** The chosen repository over what the view draws of it. */
function Chosen({ target, focused, service, folders, children }: ChosenProps): ReactNode {
  const [choice, setChoice] = useState<{ folder: string | undefined; remote: string | undefined }>({ folder: target.folder, remote: undefined });
  const [remotes, setRemotes] = useState<{ list: readonly GitHubRemote[]; current: string | undefined }>({ list: [], current: undefined });
  const folder = choice.folder && folders.includes(choice.folder) ? choice.folder : (folders[0] ?? '');
  const ref: RepoRef = { projectId: projectOf(target), folder, remote: choice.remote };
  const keep = useKeepRemote(ref.projectId, service);
  const choose = (next: string, remote?: string): void => {
    setChoice({ folder: next, remote });
    if (remote !== undefined) keep(next, remote);
  };
  useRepoKeys(focused, { folders, ref, remotes: remotes.list, choose });
  const offerRemotes = (list: readonly GitHubRemote[] = [], current?: string): void => {
    if (current !== remotes.current || list.length !== remotes.list.length) setRemotes({ list, current });
  };
  const named = heading(folders, folder, remotes);
  const pinned = !ref.remote && remotes.current ? { ...ref, remote: remotes.current } : ref;
  const drawn = children({ ref, pinned, folders, offerRemotes });
  return (
    <box flexDirection="column" flexGrow={1} flexShrink={1} flexBasis={0} minHeight={1}>
      {named ? <Message text={named} /> : null}
      <box key={`${folder}\n${choice.remote ?? ''}`} flexDirection="column" flexGrow={1} flexShrink={1} flexBasis={0} minHeight={1}>
        {service === 'gitlab' ? (
          <GitlabStatus repo={ref} focused={focused}>
            {drawn}
          </GitlabStatus>
        ) : (
          drawn
        )}
      </box>
    </box>
  );
}

/** Reads which repositories of the project are on `service` and draws the view of the chosen one, or says why none is. */
export function RepoGate({ target, focused, service, children }: Readonly<RepoViewProps & { readonly service: Service; readonly children: (repo: Repo) => ReactNode }>): ReactNode {
  const projectId = projectOf(target);
  const forges = useLoaded(`forges ${projectId}`, async (link) => answered(await link.request('get-project-forges', projectId), `${NAMES[service]} could not be read.`));
  const found = forges.data ? reposOf(forges.data, service) : null;
  const none = !!found && !found.folders.length;
  useEvery(forges.data?.isAsking ? ASK_AGAIN_MS : false, forges.reload, forges.loading);
  useKeys(focused && none, [{ key: 'r', label: 'read again', run: forges.reload }]);
  return (
    <State of={forges}>
      {() =>
        found && found.folders.length ? (
          <Chosen target={target} focused={focused} service={service} folders={found.folders}>
            {children}
          </Chosen>
        ) : (
          <Message text={found?.why ?? ''} />
        )
      }
    </State>
  );
}
