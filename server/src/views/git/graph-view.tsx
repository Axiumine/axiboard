// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// History: the Git Graph of one repository or of several merged, searched with /, a commit opened with its files and
// diffs, commits and branches compared, and every action of the graph.
import type { RepoRow } from '@axiboard/shared/git-multi-history';
import { useRef, type ReactNode } from 'react';
import type { ViewProps } from '../../ui/contract';
import { useShell } from '../../ui/hooks';
import { Message, State } from '../../ui/state';
import { CommitDetails } from './commit-details';
import { CompareView } from './compare-view';
import { useHistory, type History } from './graph-data';
import { useGraphKeys } from './graph-keys';
import { GraphList } from './graph-list';
import { useTicks, type Ticks } from './graph-ticks';
import { useRepositories } from './repos';
import { RunningLine } from './running-line';
import { useRunner } from './runner';
import { useShown, type Shown } from './shown';
import { useTrust } from './trust';
import { useVcs, type Versions } from './vcs';

const NONE = {};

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

function Opened({ versions, ticks, focused }: Readonly<{ versions: Versions; ticks: Ticks; focused: boolean }>): ReactNode {
  const opened = ticks.opened;
  if (opened?.kind === 'commit') return <CommitDetails id={versions.id} folder={opened.folder} hash={opened.hash} focused={focused} onClose={ticks.close} />;
  if (opened?.kind === 'compare') return <CompareView id={versions.id} folder={opened.folder} commits={opened.commits} focused={focused} onClose={ticks.close} />;
  return null;
}

function Problems({ history, shown }: Readonly<{ history: History; shown: Shown }>): ReactNode {
  return history.errors.map((problem) => <Message key={problem.folder} text={`${shown.label(problem.folder)}: ${problem.error}`} tone="danger" />);
}

export function GraphView({ target, focused }: ViewProps): ReactNode {
  const projectId = target.projectId ?? '';
  const { dialogs, navigation } = useShell();
  const versions = useVcs(projectId);
  const { info, repos } = useRepositories(versions, target.folder);
  const shown = useShown(projectId, repos, target.folder);
  const history = useHistory(versions, shown.folders);
  useTrust(versions, history.read.data?.configs ?? NONE, history.read.reload);
  const ticks = useTicks(dialogs);
  const runner = useRunner(versions.id, history.read.reload);
  const current = useRef<RepoRow | null>(null);
  const open = (row: RepoRow): void => {
    // The uncommitted changes are no commit: Changes shows them.
    if (row.kind === 'uncommitted') navigation.open('git.changes', { projectId, folder: row.folder });
    else ticks.open(row);
  };
  useGraphKeys({ focused, projectId, versions, history, shown, repos, ticks, runner, current: () => history.merged.rows.find((row) => row.hash === current.current?.hash) ?? null });
  return (
    <box flexDirection="column" flexGrow={1} flexShrink={1} flexBasis={0} minHeight={1}>
      <RunningLine running={runner.running} />
      <Opened versions={versions} ticks={ticks} focused={focused} />
      <box flexDirection="column" flexGrow={1} flexShrink={1} flexBasis={0} minHeight={1} visible={ticks.opened === null}>
        <State of={history.read.data && info.data ? history.read : { data: undefined, error: info.error ?? history.read.error, loading: true }}>
          {() => (
            <>
              <Message text={headsText(history, shown)} tone="info" />
              <Problems history={history} shown={shown} />
              <GraphList
                rows={history.merged.rows}
                palette={history.read.data?.palette ?? []}
                ticked={ticks.ticked}
                label={shown.folders.length > 1 ? shown.label : null}
                focused={focused && ticks.opened === null}
                first={target.focusOn?.['commit']}
                onSelect={(row) => (current.current = row)}
                onOpen={open}
                onEnd={history.loadMore}
              />
            </>
          )}
        </State>
      </box>
    </box>
  );
}
