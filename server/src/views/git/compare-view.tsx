// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Two to four commits (or branches, by their tips) compared step by step: A→B, B→C. The files of every step are one
// table; a step of it opens its diffs, with a code review of its own.
import { compareMatrix, compareSteps, compareTarget, type CompareStep, type MatrixRow } from '@axiboard/shared/git-compare';
import type { FileChange } from '@axiboard/shared/remote/dto-git';
import { statusLetter } from '@axiboard/shared/git-tree';
import { useState, type ReactNode } from 'react';
import type { Link } from '../../link/link';
import { useKeys, useLoaded } from '../../ui/hooks';
import { plainText } from '../../ui/plain-text';
import { State } from '../../ui/state';
import { Table, type Column } from '../../ui/table';
import { useTheme } from '../../ui/theme';
import { statText } from './file-rows';
import { FilesPane } from './files-pane';
import { refused } from './failure';

async function stepFiles(link: Link, at: { id: string; folder: string }, step: CompareStep): Promise<FileChange[]> {
  const answer = refused(await link.request('get-git-graph-compare-detail', at.id, at.folder, step.from, compareTarget(step.to)));
  return answer.files ?? [];
}

export interface CompareViewProps {
  readonly id: string;
  readonly folder: string;
  /** Oldest first, with their names. */
  readonly commits: readonly { hash: string; label: string }[];
  readonly focused: boolean;
  readonly onClose: () => void;
}

// nosemgrep: ajinabraham.njsscan.crypto.timing_attack_node.node_timing_attack -- a commit's hash, which is no secret
const nameOf = (commits: CompareViewProps['commits'], hash: string): string => commits.find((commit) => commit.hash === hash)?.label ?? hash.slice(0, 8);

function columnsOf(steps: readonly CompareStep[], commits: CompareViewProps['commits'], step: number): Column<MatrixRow<FileChange>>[] {
  return [
    { title: 'File', text: (row) => row.path },
    ...steps.map((one, at): Column<MatrixRow<FileChange>> => ({
      title: `${at === step ? '› ' : ''}${nameOf(commits, one.from)}→${nameOf(commits, one.to)}`,
      width: 22,
      text: (row) => {
        const file = row.cells[at];
        return file ? `${statusLetter(file)} ${statText(file)}` : '·';
      },
    })),
  ];
}

export function CompareView({ id, folder, commits, focused, onClose }: CompareViewProps): ReactNode {
  const theme = useTheme();
  const steps = compareSteps(commits.map((commit) => commit.hash));
  const [step, setStep] = useState(0);
  const [open, setOpen] = useState(false);
  const loaded = useLoaded(`git-compare:${id}\n${folder}\n${commits.map((commit) => commit.hash).join(',')}`, (link) => Promise.all(steps.map((one) => stepFiles(link, { id, folder }, one))));
  const turn = (by: number): void => setStep((step + by + steps.length) % steps.length);
  useKeys(focused && !open, [
    { key: 'left', label: 'step', run: () => turn(-1) },
    { key: 'right', label: 'step', run: () => turn(1) },
    { key: 'escape', label: 'back', run: onClose },
  ]);
  return (
    <box flexDirection="column" flexGrow={1} flexShrink={1} flexBasis={0} minHeight={1}>
      <text fg={theme.accent} flexShrink={0}>
        {plainText(`Compare ${commits.map((commit) => commit.label).join(' → ')}`)}
      </text>
      <State of={loaded}>
        {(files) =>
          open ? (
            steps.filter((_, at) => at === step).map((one) => <FilesPane key={one.from} id={id} folder={folder} from={one.from} to={compareTarget(one.to)} files={files.slice(step, step + 1).flat()} focused={focused} record={{ review: `${one.from}..${one.to}`, reset: null }} onClose={() => setOpen(false)} />)
          ) : (
            <Table items={compareMatrix(files)} columns={columnsOf(steps, commits, step)} keyOf={(row) => row.path} focused={focused} onOpen={() => setOpen(true)} empty="No files differ" />
          )
        }
      </State>
    </box>
  );
}
