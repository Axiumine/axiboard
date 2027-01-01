// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Changes: every repository of the project with what is staged and what is not, and beside it the diff of the file
// under the cursor. From here: stage and unstage (files, hunks, lines), discard, ignore, edit, commit, pull, push, fetch.
import { useMemo, type ReactNode } from 'react';
import type { ViewProps } from '../../ui/contract';
import { useMayLeave, useShell } from '../../ui/hooks';
import { List } from '../../ui/list';
import { Split } from '../../ui/split';
import { State } from '../../ui/state';
import { useFocusOn } from './changes-focus';
import { useChangesKeys } from './changes-keys';
import type { MenuAsks } from './changes-menu';
import type { Ops } from './changes-ops';
import { ChangesRight } from './changes-right';
import { InitGit } from './init-git';
import { changeRows, fileAway, listRowOf, type ChangeRow } from './changes-rows';
import { useChangesState, type ChangesStore, type Panel } from './changes-state';
import { useRepositories } from './repos';
import { RunningLine } from './running-line';
import { useRunner, type Runner } from './runner';
import { fetchAll, pull, push, type Sync } from './sync';
import { useVcs, type Versions } from './vcs';
import { projectOf } from '../../ui/target';

interface Asked {
  readonly ops: Ops;
  readonly runner: Runner;
  readonly state: ChangesStore;
  readonly row: ChangeRow | undefined;
  readonly projectId: string;
}

/** What a row and the keys ask of the view. */
function useAsks({ ops, runner, state, row, projectId }: Asked): MenuAsks {
  const { navigation } = useShell();
  const mayLeave = useMayLeave();
  const panel = (next: Panel): void => mayLeave(() => state.set({ panel: next, side: 'right' }));
  const sync: Sync = { link: ops.link, dialogs: ops.dialogs, id: ops.id, vcs: ops.vcs, runner };
  const repo = row?.repo.git ? row.repo : undefined;
  return {
    ops,
    lines: () => panel({ kind: 'lines' }),
    edit: (at) => panel({ kind: 'edit', row: at }),
    commit: (folder) => panel({ kind: 'commit', folder }),
    history: (folder) => navigation.open('git.graph', { projectId, folder }),
    pull: () => repo && void pull(sync, repo),
    push: () => repo && void push(sync, repo),
    fetch: () => repo && void fetchAll(sync, repo),
  };
}

function useChanges(projectId: string, only: string | undefined, versions: Versions) {
  const { link, dialogs } = useShell();
  const state = useChangesState();
  const { info, repos } = useRepositories(versions, only);
  const rows = useMemo(() => changeRows(repos, { tree: state.tree, collapsed: state.collapsed, vcs: versions.vcs }), [repos, state.tree, state.collapsed, versions.vcs]);
  const row = rows.find((one) => one.key === state.selected) ?? rows[0];
  const runner = useRunner(versions.id, info.reload);
  const ops: Ops = { link, dialogs, id: versions.id, vcs: versions.vcs, reload: info.reload };
  const asks = useAsks({ ops, runner, state, row, projectId });
  return { dialogs, state, info, repos, rows, row, runner, asks };
}

export function ChangesView({ target, focused }: ViewProps): ReactNode {
  const projectId = projectOf(target);
  const mayLeave = useMayLeave();
  const read = useVcs(projectId);
  // The other system reads its own repositories: an editor open on this one would go with them.
  const versions: Versions = { ...read, toggle: () => mayLeave(read.toggle) };
  const changes = useChanges(projectId, target.folder, versions);
  const { state, info, repos, rows, row, runner, asks, dialogs } = changes;
  useChangesKeys({ focused, row, state, asks, dialogs, versions, refresh: info.reload, cancel: runner.cancel });
  useFocusOn(target.focusOn, rows, state);
  const open = (one: ChangeRow): void => {
    if (one.kind === 'folder') state.fold(one.key);
    else if (one.kind === 'file') state.set({ side: 'right' });
  };
  const onFile = (direction: 1 | -1): void => {
    const next = fileAway(rows, row?.key, direction);
    if (next) state.set({ selected: next });
  };
  return (
    <box flexDirection="column" flexGrow={1} flexShrink={1} flexBasis={0} minHeight={1}>
      <RunningLine running={runner.running} />
      <InitGit projectId={projectId} info={info} focused={focused} />
      <State of={info} empty="No folder of this project is attached yet." isEmpty={() => !repos.length}>
        {() => (
          <Split
            side={state.side}
            onSide={(side) => state.set({ side })}
            left={
              <List
                items={rows}
                keyOf={(one) => one.key}
                row={listRowOf}
                focused={focused && state.side === 'left'}
                selected={state.selected}
                onSelect={(one) => state.set({ selected: one.key, ...(state.panel.kind === 'commit' || state.panel.kind === 'edit' ? {} : { panel: { kind: 'diff' as const } }) })}
                onOpen={open}
              />
            }
            right={<ChangesRight id={versions.id} vcs={versions.vcs} repos={repos} row={row} state={state} focused={focused && state.side === 'right'} onFile={onFile} changed={info.reload} />}
          />
        )}
      </State>
    </box>
  );
}
