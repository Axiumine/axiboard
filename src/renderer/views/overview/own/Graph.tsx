// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The latest commits of a repository with the lines of their graph, as the History draws them: as many as fit, each of them
// opens there. With several repositories, one at a time.
import { useEffect, useReducer, useState } from 'react';
import type { ReactElement } from 'react';
import { rowsThatFit } from '../../../../../shared/src/overview/fit';
import type { CommitRef, GraphCommit, GraphSource } from '../../../../../shared/src/overview/sources-git';
import { commitTitle, refsShown } from '../../../../../shared/src/overview/widgets/git-graph';
import { graphsOf } from '../../../../../shared/src/overview/widgets/git';
import { softSource } from '../../../../../shared/src/overview/view-state';
import { agoText } from '../../../../../shared/src/overview/when';
import { usePainter } from '../../../theme/react';
import { ActionButton, type RunAction } from '../bodies/parts';
import { cardFit } from '../fit';
import { gridDeps } from '../grid-deps';
import type { OwnProps } from './index';

/** Of a commit: lower than the History's, and than a row of another widget. overview.css has it too. */
const COMMIT_HEIGHT = 24;
const LANE_WIDTH = 12;
/** The names of a commit there is room for beside its subject: the others are counted. */
const REFS = 2;

/** The repository each project was left on, as long as this window is open. */
const chosen = new Map<string, string>();

const PILLS: Record<CommitRef['kind'], string> = {
  head: 'gg-pill-local gg-pill-head',
  branch: 'gg-pill-local',
  remote: 'gg-pill-remote',
  tag: 'gg-pill-tag',
};

function Refs({ refs }: Readonly<{ refs: readonly CommitRef[] }>): ReactElement | null {
  const { shown, more } = refsShown(refs, REFS);
  if (!shown.length) return null;
  return (
    <span className="ov-w-refs">
      {shown.map(({ kind, name }) => (
        <span key={`${kind} ${name}`} className={`gg-pill ${PILLS[kind]}`}>
          <span>{name}</span>
        </span>
      ))}
      {more > 0 ? <span className="ov-w-meta">+{more}</span> : null}
    </span>
  );
}

type CommitProps = Readonly<{
  commit: GraphCommit;
  repoPath: string;
  /** Its repository, where nothing else in the card says which one it is. */
  folder: string | undefined;
  now: number;
  onAction: RunAction;
}>;

function Commit({ commit, repoPath, folder, now, onAction }: CommitProps): ReactElement {
  const { hash, subject, author, at, refs } = commit;
  const title = commitTitle(commit, now);
  return (
    <li className="ov-w-row">
      <ActionButton className="ov-w-main ov-w-open" action={{ op: 'open-commit', vcs: 'git', repoPath, hash }} label={title} title={title} onAction={onAction}>
        <Refs refs={refs} />
        <span className="ov-w-words">
          <span className="ov-w-text">{subject || hash.slice(0, 7)}</span>
        </span>
        <span className="ov-w-detail">{author}</span>
        <span className="ov-w-meta">{[folder, agoText(at, now)].filter(Boolean).join(' · ')}</span>
      </ActionButton>
    </li>
  );
}

type PickerProps = Readonly<{ graphs: GraphSource['parts']; shown: string; onPick: (repoPath: string) => void }>;

const Picker = ({ graphs, shown, onPick }: PickerProps): ReactElement => (
  <select className="ws-select ov-w-picker" aria-label="Repository" value={shown} onChange={(event) => onPick(event.currentTarget.value)}>
    {graphs.map(({ repoPath, name }) => (
      <option key={repoPath} value={repoPath}>
        {name}
      </option>
    ))}
  </select>
);

/** The lines take the style the user gave the History, once it is read. */
function useGraphStyle(projectId: string): void {
  const [, drawAgain] = useReducer((times: number) => times + 1, 0);
  useEffect(() => {
    let isHere = true;
    void gridDeps.readGraphStyle(projectId).then(() => {
      if (isHere) drawAgain();
    });
    return () => {
      isHere = false;
    };
  }, [projectId]);
}

export function Graph({ project, sources, now, room, onAction }: OwnProps): ReactElement | null {
  const [repoPath, setRepoPath] = useState(() => chosen.get(project.id));
  useGraphStyle(project.id);
  const painter = usePainter();
  const source = softSource({ sources, now }, 'graph');
  const graphs = source ? graphsOf(source) : [];
  const graph = graphs.find((one) => one.repoPath === repoPath) ?? graphs.at(0);
  if (!graph) return null;
  const { field } = cardFit.heights;
  const hasPicker = graphs.length > 1 && room >= field + COMMIT_HEIGHT;
  const commits = graph.items.slice(
    0,
    rowsThatFit(
      room - (hasPicker ? field : 0),
      graph.items.map(() => COMMIT_HEIGHT),
    ),
  );
  const folder = graphs.length > 1 && !hasPicker ? graph.name : undefined;
  const lines = gridDeps.graphLines(project.id, commits, { rowHeight: COMMIT_HEIGHT, laneWidth: LANE_WIDTH });
  const pick = (path: string): void => {
    chosen.set(project.id, path);
    setRepoPath(path);
  };
  return (
    <>
      {hasPicker ? <Picker graphs={graphs} shown={graph.repoPath} onPick={pick} /> : null}
      <div className="ov-w-graph">
        {/* nosemgrep: typescript.react.security.audit.react-dangerouslysetinnerhtml.react-dangerouslysetinnerhtml -- the SVG holds numbers and escaped palette colours, no commit text; the painter escapes its colours */}
        <div className="ov-w-lanes" aria-hidden="true" dangerouslySetInnerHTML={{ __html: painter.markup(lines) }} />
        <ul className="ov-w-rows">
          {commits.map((commit) => (
            <Commit key={commit.hash} commit={commit} repoPath={graph.repoPath} folder={folder} now={now} onAction={onAction} />
          ))}
        </ul>
      </div>
    </>
  );
}
