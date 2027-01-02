// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// History: the Git Graph of one repository or of several merged, searched with /, a commit opened with its files and
// diffs, commits and branches compared, and every action of the graph.
import type { RepoRow } from '@axiboard/shared/git-multi-history';
import { repoColor } from '@axiboard/shared/repo-colors';
import type { Repository } from '@axiboard/shared/remote/dto-git';
import { useRef, useState, type ReactNode, type RefObject } from 'react';
import type { ViewProps } from '../../ui/contract';
import { useCommands } from '../../ui/command-registry';
import { useShell } from '../../ui/hooks';
import { Message, State } from '../../ui/state';
import { clearAvatars } from './avatar';
import { CommitDetails } from './commit-details';
import { CompareView } from './compare-view';
import { useHistory, type History } from './graph-data';
import { neighbourIn } from './graph-jumps';
import { useGraphKeys } from './graph-keys';
import { GraphList } from './graph-list';
import { useRefPicks } from './graph-picks';
import { repoLook } from './graph-settings';
import { useTicks, type Ticks } from './graph-ticks';
import { useHistoryPicks } from './history-picks';
import { RefFilter } from './ref-filter';
import { refsLabel, type Listing } from './ref-rows';
import { useRepositories } from './repos';
import { useSlowLook } from './slow-look';
import { RunningLine } from './running-line';
import { useRunner, type Runner } from './runner';
import { leaveBranch } from './scope';
import { useShown, type Shown } from './shown';
import { useTrust } from './trust';
import { useActionSlot } from './use-action-slot';
import { IssueLinks } from './issue-text';
import { useVcs, type Versions } from './vcs';
import { projectOf } from '../../ui/target';

/** "On main", or where a detached checkout is. */
function headText(info: History['infos'][string] | undefined): string {
  if (info?.currentBranch) return `On ${info.currentBranch}`;
  return info?.headHash ? `Detached at ${info.headHash.slice(0, 7)}` : '';
}

/** "On main · lib: detached at 1234567". */
export function headsText(history: History, shown: Shown): string {
  const several = shown.folders.length > 1;
  return shown.folders
    .map((folder) => {
      const text = headText(history.infos[folder]);
      return text && several ? `${shown.label(folder)}: ${text}` : text;
    })
    .filter(Boolean)
    .join(' · ');
}

/** Where the list says how its cursor goes to a commit of a repository. */
type Mover = RefObject<(folder: string, sha: string) => void>;

interface OpenedProps {
  readonly versions: Versions;
  readonly history: History;
  readonly ticks: Ticks;
  readonly runner: Runner;
  readonly mover: Mover;
  readonly focused: boolean;
}

function Opened({ versions, history, ticks, runner, mover, focused }: OpenedProps): ReactNode {
  const opened = ticks.opened;
  if (opened === null) return null;
  const { folder } = opened;
  if (opened.kind === 'compare') return <CompareView id={versions.id} folder={folder} commits={opened.commits} focused={focused} onClose={ticks.close} />;
  const go = (sha: string): void => {
    ticks.show(folder, sha);
    mover.current(folder, sha);
  };
  const walk = { near: neighbourIn(history.merged.rows, folder), go };
  const { avatars } = repoLook(history.configs[folder], history.settings);
  return <CommitDetails id={versions.id} folder={folder} hash={opened.hash} focused={focused} onClose={ticks.close} runner={runner} markdown={history.settings.markdown} avatar={avatars} walk={walk} />;
}

/** The branch checked out in each repository; none for a detached one. */
const headsOf = (repos: readonly Repository[]): Readonly<Record<string, string | undefined>> => Object.fromEntries(repos.map((repo) => [repo.path, repo.detached ? undefined : repo.branch]));

/** The checked-out commit of the repository in front, where its settings scroll to it on load. */
function scrollTarget(history: History, primary: string | undefined): string | undefined {
  if (history.configs[primary ?? '']?.['onLoadScrollToHead'] !== true) return undefined;
  return history.merged.rows.find((row) => row.folder === primary && row.isHead)?.sha;
}

const nothing = (): void => {};

function Problems({ history, shown }: Readonly<{ history: History; shown: Shown }>): ReactNode {
  return history.errors.map((problem) => <Message key={problem.folder} text={`${shown.label(problem.folder)}: ${problem.error}`} tone="danger" />);
}

interface ListedProps {
  readonly versions: Versions;
  readonly history: History;
  readonly shown: Shown;
  readonly listing: Listing;
  readonly ticks: Ticks;
  readonly mover: Mover;
  readonly focused: boolean;
  readonly info: ReturnType<typeof useRepositories>['info'];
  /** The commit this view was opened for. */
  readonly first: string | undefined;
  /** The project's repositories, whose order gives each its colour. */
  readonly paths: readonly string[];
  /** The row the cursor came to. */
  readonly onSelect: (row: RepoRow) => void;
  readonly onOpen: (row: RepoRow) => void;
}

/** What is checked out and selected, what could not be read, and the rows. */
function Listed({ versions, history, shown, listing, ticks, mover, focused, info, first, paths, onSelect, onOpen }: ListedProps): ReactNode {
  const { settings, merged } = history;
  // Each repository in its own colour, the desktop's and the phone's (shared/src/repo-colors.ts).
  const tagOf = (folder: string) => ({ name: shown.label(folder), color: repoColor(paths, folder) });
  return (
    <State of={history.read.data && info.data ? history.read : { data: undefined, error: info.error ?? history.read.error, loading: true }}>
      {() => (
        <>
          <Message text={[headsText(history, shown), refsLabel(listing)].filter(Boolean).join(' · ')} tone="info" />
          <Problems history={history} shown={shown} />
          {!settings.automatic && merged.hasMore ? <Message text="There are more commits: shift+m loads them" /> : null}
          <GraphList
            id={versions.id}
            rows={merged.rows}
            settings={settings}
            lookOf={(folder) => repoLook(history.configs[folder], settings)}
            ticked={ticks.ticked}
            tagOf={shown.folders.length > 1 ? tagOf : null}
            focused={focused}
            first={first ?? scrollTarget(history, shown.primary)}
            mover={mover}
            onSelect={onSelect}
            onOpen={onOpen}
            onEnd={settings.automatic ? history.loadMore : nothing}
          />
        </>
      )}
    </State>
  );
}

/** "Clear Avatar Cache", in the palette. */
function useClearCommand(): void {
  const { link, dialogs } = useShell();
  useCommands([{ id: 'clear-avatar-cache', label: 'Clear Avatar Cache', group: 'Git', run: () => void clearAvatars(link, dialogs) }]);
}

export function GraphView({ target, focused }: ViewProps): ReactNode {
  const projectId = projectOf(target);
  const { dialogs, navigation } = useShell();
  const versions = useVcs(projectId);
  const { info, repos, read } = useRepositories(versions, target.folder);
  const shown = useShown(projectId, repos, target.folder);
  // By the id the calls carry: Mercurial's tags are not Git's.
  const picks = useRefPicks(versions.id);
  const history = useHistory(versions, shown.folders, { heads: headsOf(repos), tagsOf: picks.tagsOf });
  // A change on disk moves the uncommitted changes of the History too.
  const reloadBoth = (): void => {
    info.reload();
    history.read.reload();
  };
  useSlowLook({ data: info.data, error: info.error, reload: reloadBoth }, read);
  const { listing, picking, picksOf } = useHistoryPicks(versions.id, picks, history);
  useTrust(versions, history.configs, history.read.reload);
  useClearCommand();
  const ticks = useTicks(dialogs);
  const runner = useRunner(versions.id, history.read.reload);
  const current = useRef<RepoRow | null>(null);
  const mover = useRef<(folder: string, sha: string) => void>(nothing);
  const [filtering, setFiltering] = useState(false);
  const slot = useActionSlot(runner.cancelOwn);
  const open = (row: RepoRow): void => {
    // The uncommitted changes are no commit: Changes shows them.
    if (row.kind !== 'uncommitted') {
      ticks.open(row);
      return;
    }
    leaveBranch(projectId);
    navigation.open('git.changes', { projectId, folder: row.folder });
  };
  const under = (): RepoRow | null => history.merged.rows.find((row) => row.hash === current.current?.hash) ?? null;
  useGraphKeys({ focused: focused && !filtering, projectId, versions, history, shown, repos, ticks, runner, slot, current: under, picksOf, branches: () => setFiltering(true) });
  const listed = ticks.opened === null && !slot.open && !filtering;
  return (
    <IssueLinks.Provider value={history.configs}>
      <box flexDirection="column" flexGrow={1} flexShrink={1} flexBasis={0} minHeight={1}>
        <RunningLine running={runner.running} />
        {slot.panel(focused)}
        <Opened versions={versions} history={history} ticks={ticks} runner={runner} mover={mover} focused={focused} />
        {filtering ? <RefFilter listing={listing} picks={picks} picking={picking} hg={versions.vcs === 'hg'} label={shown.label} focused={focused && !slot.open} onClose={() => setFiltering(false)} menu={{ projectId, versions, history, repos, ticks, runner, slot, picksOf }} /> : null}
        <box flexDirection="column" flexGrow={1} flexShrink={1} flexBasis={0} minHeight={1} visible={listed}>
          <Listed versions={versions} history={history} shown={shown} listing={listing} ticks={ticks} mover={mover} focused={focused && listed} info={info} first={target.focusOn?.['commit']} paths={repos.map((repo) => repo.path)} onSelect={(row) => (current.current = row)} onOpen={open} />
        </box>
      </box>
    </IssueLinks.Provider>
  );
}
