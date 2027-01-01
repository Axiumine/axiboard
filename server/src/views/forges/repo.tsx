// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Which repositories of a project a forge view reads: the ones of that service, the folder asked for first, chosen with
// `p` when there are several (a view that shows them together takes several). The remote of each is the one the computer
// keeps, until `o` picks another, which the computer keeps then.
// A GitLab view says first what stands in its way: glab missing or not signed in.
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { noForgeText } from '@axiboard/shared/git-views';
import { statusProblem } from '@axiboard/shared/gitlab-model';
import type { RepoRef } from '@axiboard/shared/issues-model';
import type { ForgesAnswer } from '@axiboard/shared/remote/dto-issues';
import type { GitHubRemote } from '@axiboard/shared/remote/dto-review';
import type { ViewTarget } from '../../ui/contract';
import { messageOf, useKeys, useLoaded, useShell } from '../../ui/hooks';
import { pickMany } from './dialogs';
import { SeveralRepos } from './repo-name';
import { useKeptRemotes, useShownFolders, type Service } from './repo-choice';
import { Message, State } from '../../ui/kit';
import { useEvery } from './hooks';
import { answered, folderName } from './text';
import { projectOf } from '../../ui/target';

export type { Service } from './repo-choice';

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
  /** The repository with its remote named: the one the last answer was read from, when none was chosen. */
  readonly pinned: RepoRef;
  readonly folders: readonly string[];
  /** The folders on screen, `ref`'s first: more than one only in a view that takes several. */
  readonly shown: readonly string[];
  /** A repository of the project, with the remote chosen for it. */
  readonly refOf: (folder: string) => RepoRef;
  /** Keeps the remotes an answer of a repository named, for `o`. */
  readonly offerRemotes: (remotes: readonly GitHubRemote[] | undefined, current: string | undefined, folder?: string) => void;
}

interface Offer {
  readonly list: readonly GitHubRemote[];
  readonly current: string | undefined;
}

type Offers = Readonly<Record<string, Offer>>;

interface RepoKeys {
  readonly folders: readonly string[];
  readonly shown: readonly string[];
  readonly offers: Offers;
  readonly several: boolean;
  readonly chooseFolders: (folders: readonly string[]) => void;
  readonly chooseRemote: (folder: string, remote: string) => void;
}

const folderChoices = (folders: readonly string[]) => folders.map((path) => ({ id: path, title: folderName(path), detail: path }));

function useRepoKeys(focused: boolean, { folders, shown, offers, several, chooseFolders, chooseRemote }: RepoKeys): void {
  const { dialogs } = useShell();
  const withRemotes = shown.flatMap((folder) => {
    const list = offers[folder]?.list ?? [];
    return list.length > 1 ? [{ folder, list }] : [];
  });
  const pickFolder = async (): Promise<void> => {
    if (several) {
      const chosen = await pickMany(dialogs, 'Repositories', folderChoices(folders), shown);
      // The last one stays: a list of no repository is no list.
      if (chosen?.size) chooseFolders(folders.filter((folder) => chosen.has(folder)));
      return;
    }
    const chosen = await dialogs.pick({ title: 'Repository', choices: folderChoices(folders), initial: String(shown[0]) });
    if (chosen !== null) chooseFolders([chosen]);
  };
  const pickRemote = async (): Promise<void> => {
    const theirs = withRemotes.map((one) => one.folder);
    const folder = theirs.length > 1 ? await dialogs.pick({ title: 'Remote of which repository?', choices: folderChoices(theirs) }) : theirs.join('');
    for (const one of withRemotes.filter((each) => each.folder === folder)) {
      const chosen = await dialogs.pick({ title: 'Remote', choices: one.list.map((remote) => ({ id: remote.name, title: remote.name, detail: `${remote.host}/${remote.slug}` })) });
      if (chosen !== null) chooseRemote(one.folder, chosen);
    }
  };
  useKeys(focused, [...(folders.length > 1 ? [{ key: 'p', label: 'repository', run: () => void pickFolder() }] : []), ...(withRemotes.length ? [{ key: 'o', label: 'remote', run: () => void pickRemote() }] : [])]);
}

/** The remotes each repository's answers named. */
function useOffers(): readonly [Offers, (folder: string, offer: Offer) => void] {
  const [offers, setOffers] = useState<Offers>({});
  const offer = (folder: string, named: Offer): void => {
    const was = offers[folder];
    if (!was || was.current !== named.current || was.list.length !== named.list.length) setOffers((all) => ({ ...all, [folder]: named }));
  };
  return [offers, offer];
}

interface ChosenProps extends RepoViewProps {
  readonly service: Service;
  readonly folders: readonly string[];
  readonly several: boolean;
  readonly kept: Readonly<Record<string, string>>;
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
export function useRemotes(repo: Repo, answer: { remotes?: GitHubRemote[] | undefined; remote?: string | undefined } | undefined, folder?: string): void {
  useEffect(() => {
    if (answer) repo.offerRemotes(answer.remotes, answer.remote, folder);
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

/** What is over the view when there is a choice: the repositories, the remote of the one. */
function heading(folders: readonly string[], shown: readonly string[], offer: Offer | undefined): string {
  const repository = folders.length > 1 ? shown.map(folderName).join(', ') : '';
  const remote = shown.length === 1 && offer && offer.list.length > 1 ? `remote ${offer.current ?? ''}` : '';
  return [repository, remote].filter(Boolean).join(' · ');
}

type Kept = Readonly<Record<string, string>>;

/**
 * The remote of each repository: the one the computer keeps, or one picked here until the computer's are read again,
 * which hold that pick or a later one of the desktop or a phone.
 */
function useRemoteChoice(kept: Kept): readonly [remoteOf: (folder: string) => string | undefined, pick: (folder: string, remote: string) => void, picks: number] {
  const [picked, setPicked] = useState<Readonly<Record<string, { readonly remote: string; readonly over: Kept }>>>({});
  const [picks, setPicks] = useState(0);
  // What is read while the question is open counts, not what was there when it was asked.
  const latest = useRef(kept);
  latest.current = kept;
  const pick = (folder: string, remote: string): void => {
    setPicked((was) => ({ ...was, [folder]: { remote, over: latest.current } }));
    setPicks((was) => was + 1);
  };
  const remoteOf = (folder: string): string | undefined => {
    const mine = picked[folder];
    return mine?.over === kept ? mine.remote : kept[folder];
  };
  return [remoteOf, pick, picks];
}

/** The chosen repositories over what the view draws of them. */
function Chosen({ target, focused, service, folders, several, kept, children }: ChosenProps): ReactNode {
  const projectId = projectOf(target);
  const [shown, chooseFolders] = useShownFolders({ folders, asked: target.folder, key: `${projectId} ${service} ${several ? 'several' : 'one'}`, several });
  const [remoteOf, pick, picks] = useRemoteChoice(kept);
  const [offers, offer] = useOffers();
  const keep = useKeepRemote(projectId, service);
  const chooseRemote = (folder: string, remote: string): void => {
    pick(folder, remote);
    keep(folder, remote);
  };
  useRepoKeys(focused, { folders, shown, offers, several, chooseFolders, chooseRemote });
  const refOf = (folder: string): RepoRef => ({ projectId, folder, remote: remoteOf(folder) });
  // A repository with no path is drawn as the project's own.
  const ref = refOf(shown[0] ?? '');
  const offered = offers[ref.folder];
  const pinned = !ref.remote && offered?.current ? { ...ref, remote: offered.current } : ref;
  const offerRemotes: Repo['offerRemotes'] = (list = [], current, folder = ref.folder) => offer(folder, { list, current });
  const named = heading(folders, shown, offered);
  const drawn = children({ ref, pinned, folders, shown, refOf, offerRemotes });
  // What was picked here starts the lists over; a choice made elsewhere reads them again where they are.
  const mounted = [...shown, picks].join('\n');
  return (
    <SeveralRepos.Provider value={folders.length > 1}>
      <box flexDirection="column" flexGrow={1} flexShrink={1} flexBasis={0} minHeight={1}>
        {named ? <Message text={named} /> : null}
        <box key={mounted} flexDirection="column" flexGrow={1} flexShrink={1} flexBasis={0} minHeight={1}>
          {service === 'gitlab' ? (
            <GitlabStatus repo={ref} focused={focused}>
              {drawn}
            </GitlabStatus>
          ) : (
            drawn
          )}
        </box>
      </box>
    </SeveralRepos.Provider>
  );
}

export interface RepoGateProps extends RepoViewProps {
  readonly service: Service;
  /** The view shows several repositories together. */
  readonly several?: boolean;
  readonly children: (repo: Repo) => ReactNode;
}

/** Reads which repositories of the project are on `service` and draws the view of the chosen ones, or says why none is. */
export function RepoGate({ target, focused, service, several = false, children }: Readonly<RepoGateProps>): ReactNode {
  const projectId = projectOf(target);
  const forges = useLoaded(`forges ${projectId}`, async (link) => answered(await link.request('get-project-forges', projectId), `${NAMES[service]} could not be read.`));
  const kept = useKeptRemotes(projectId, service);
  const found = forges.data ? reposOf(forges.data, service) : null;
  const none = !!found && !found.folders.length;
  useEvery(forges.data?.isAsking ? ASK_AGAIN_MS : false, forges.reload, forges.loading);
  useKeys(focused && none, [{ key: 'r', label: 'read again', run: forges.reload }]);
  const chosen = (folders: readonly string[]): ReactNode =>
    kept ? (
      <Chosen target={target} focused={focused} service={service} folders={folders} several={several} kept={kept}>
        {children}
      </Chosen>
    ) : (
      <Message text="Loading…" />
    );
  return <State of={forges}>{() => (found && found.folders.length ? chosen(found.folders) : <Message text={found?.why ?? ''} />)}</State>;
}
