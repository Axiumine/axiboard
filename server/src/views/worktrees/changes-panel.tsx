// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What a worktree holds that is nowhere else: its uncommitted files (with their diffs) and the commits no remote has.
// Read only.
import type { Change, Worktree, WorktreeChanges } from '@axiboard/shared/remote/dto-git';
import { splitVcsId } from '@axiboard/shared/vcs-id';
import { changesMeta, changesVerdict, changeState, commitStat, unpushedSummary } from '@axiboard/shared/worktree-changes';
import { worktreeLabel } from '@axiboard/shared/worktree-list';
import { useState, type ReactNode } from 'react';
import { DiffView } from '../../ui/diff-view';
import { escapeIsHeld, useKeys, useLoaded } from '../../ui/hooks';
import { List } from '../../ui/list';
import { Split } from '../../ui/split';
import { Message, State } from '../../ui/state';
import { useTheme } from '../../ui/theme';
import { useDiffFileKeys } from '../files/diff-keys';
import { refused } from '../git/failure';
import type { Ops } from './ops';

export interface ChangesPanelProps {
  readonly ops: Ops;
  readonly wt: Worktree;
  readonly focused: boolean;
  readonly onDone: () => void;
}

function Unpushed({ info }: Readonly<{ info: WorktreeChanges }>): ReactNode {
  const theme = useTheme();
  const summary = unpushedSummary(info);
  const commits = info.unpushed.commits.slice(0, 8);
  return (
    <box flexDirection="column" flexShrink={0}>
      <text fg={theme.info}>{`Unpushed commits · ${summary.meta}`}</text>
      {commits.length ? null : <Message text={summary.empty} />}
      {commits.map((commit) => (
        <text key={commit.hash} fg={theme.text} wrapMode="none" truncate>
          {[`${commit.shortHash} ${commit.subject}`, commitStat(commit)].filter(Boolean).join(' · ')}
        </text>
      ))}
    </box>
  );
}

function FileDiff({ ops, wt, path, focused, onFile }: Readonly<{ ops: Ops; wt: Worktree; path: string; focused: boolean; onFile: (direction: 1 | -1) => void }>): ReactNode {
  const loaded = useLoaded(`worktree-diff:${wt.path}\n${path}`, async (link) => refused(await link.request('worktree-file-diff', ops.id, wt.path, path)));
  const keys = useDiffFileKeys({ folder: wt.path, projectId: splitVcsId(ops.id).projectId });
  return <State of={loaded}>{(data) => <DiffView diff={data.diff} path={path} focused={focused} onFile={onFile} keys={keys} />}</State>;
}

function Body({ info, props }: Readonly<{ info: WorktreeChanges; props: ChangesPanelProps }>): ReactNode {
  const { ops, wt, focused } = props;
  const [side, setSide] = useState<'left' | 'right'>('left');
  const [path, setPath] = useState<string | null>(null);
  const verdict = changesVerdict(info);
  const chosen = info.changes.find((change) => change.path === path) ?? info.changes[0];
  const step = (direction: 1 | -1): void => {
    const next = info.changes.at((info.changes.findIndex((change) => change === chosen) + direction) % info.changes.length);
    if (next) setPath(next.path);
  };
  useKeys(focused, [
    { key: 'left', label: 'files', run: () => setSide('left') },
    { key: 'right', label: 'diff', run: () => setSide('right') },
  ]);
  const row = (change: Change) => ({ title: change.path, detail: changeState(change) });
  const left = (
    <box flexDirection="column" flexGrow={1} minHeight={1}>
      {verdict.lines.map((line) => (
        <Message key={line} text={line} tone={verdict.safe ? 'ok' : 'warning'} />
      ))}
      <Unpushed info={info} />
      <Message text={`Uncommitted · ${changesMeta(info) || 'nothing'}`} tone="info" />
      <List items={info.changes} keyOf={(change) => change.path} row={row} focused={focused && side === 'left'} selected={chosen?.path} onSelect={(change) => setPath(change.path)} onOpen={() => setSide('right')} />
    </box>
  );
  return <Split side={side} onSide={setSide} ratio={0.5} left={left} right={chosen ? <FileDiff key={chosen.path} ops={ops} wt={wt} path={chosen.path} focused={focused && side === 'right'} onFile={step} /> : null} />;
}

export function ChangesPanel(props: ChangesPanelProps): ReactNode {
  const { ops, wt, focused, onDone } = props;
  const loaded = useLoaded(`worktree-changes:${wt.path}`, async (link) => refused(await link.request('worktree-changes', ops.id, wt.path)));
  // A diff that finds holds Escape.
  const back = (): void => {
    if (!escapeIsHeld()) onDone();
  };
  useKeys(focused, [{ key: 'escape', label: 'back', run: back }]);
  return (
    <box flexDirection="column" flexGrow={1} flexShrink={1} flexBasis={0} minHeight={1}>
      <Message text={`What ${worktreeLabel(wt)} holds`} tone="accent" />
      <State of={loaded}>{(info) => <Body info={info} props={props} />}</State>
    </box>
  );
}
