// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// One merge request of the list: its state, title, labels and chips, who opened it and when, its branches, milestone
// and comments, the sessions started on it, the tools of its address and Start, as a todo has it. A click opens its page.
import type { KeyboardEvent, ReactElement } from 'react';
import { Label } from '../../issues/parts';
import { relative } from '../../pull-requests/commits-checks-helpers';
import { pageDeps } from '../page-deps';
import type { GitlabLink } from '../page-deps';
import { MR_FILE, mrKey, mrPrompt } from './model';
import type { MrRow as Row } from './model';
import { Chips, StateIcon, Tools, stateMark } from './parts';

/** Where a merge request is: the project, the folder, and the project on its host. */
export interface MrSource {
  project: { id: string };
  repoPath: string;
  host: string;
  fullPath: string;
}

function whenText(mr: Row): string {
  if (mr.state === 'merged') return `merged ${relative(mr.mergedAt, new Date())}`;
  if (mr.state === 'closed') return `closed ${relative(mr.closedAt, new Date())}`;
  return `opened ${relative(mr.createdAt, new Date())}`;
}

function Meta({ mr }: Readonly<{ mr: Row }>): ReactElement {
  return (
    <div className="pr-meta">
      <span className="pr-number">!{mr.iid}</span>
      <span>{`${mr.author.username} · ${whenText(mr)}`}</span>
      <span>{`${mr.sourceBranch} → ${mr.targetBranch}`}</span>
      {mr.milestone ? <span>{`milestone ${mr.milestone.title}`}</span> : null}
      {mr.comments ? <span>{`${mr.comments} comment${mr.comments === 1 ? '' : 's'}`}</span> : null}
      {mr.assignees.length ? <span>{`assigned to ${mr.assignees.map((person) => person.username).join(', ')}`}</span> : null}
      {mr.reviewers.length ? <span>{`review by ${mr.reviewers.map((person) => person.username).join(', ')}`}</span> : null}
    </div>
  );
}

/** How many labels a row shows: the title keeps its room, the page's sidebar has them all. */
export const ROW_LABELS = 3;

function RowLabels({ labels }: Readonly<{ labels: Row['labels'] }>): ReactElement {
  const rest = labels.slice(ROW_LABELS);
  return (
    <>
      {labels.slice(0, ROW_LABELS).map((label) => (
        <Label key={label.name} label={label} />
      ))}
      {rest.length ? <Label label={{ name: `+${rest.length}`, color: '', description: rest.map((label) => label.name).join('\n') }} /> : null}
    </>
  );
}

export const itemTextOf = (source: MrSource, iid: number): string => mrKey(source.fullPath, iid);
export const promptOf = (source: MrSource, mr: Pick<Row, 'iid' | 'title' | 'sourceBranch' | 'targetBranch'>): string => mrPrompt({ host: source.host, path: source.fullPath }, mr, source.repoPath);

export function MrRow({ source, mr, links, onOpen }: Readonly<{ source: MrSource; mr: Row; links: GitlabLink[]; onOpen: () => void }>): ReactElement {
  const mark = stateMark(mr);
  const itemText = itemTextOf(source, mr.iid);
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>): void => {
    if (event.target !== event.currentTarget || (event.key !== 'Enter' && event.key !== ' ')) return;
    event.preventDefault();
    onOpen();
  };
  return (
    <div className="pr-item iss-item" data-mr={mr.iid}>
      <div className="pr-row iss-row" role="button" tabIndex={0} onClick={onOpen} onKeyDown={onKeyDown}>
        <StateIcon tone={mark.tone} />
        <div className="pr-main">
          <div className="pr-line">
            <span className="pr-title" title={mr.title}>
              {mr.title}
            </span>
            <RowLabels labels={mr.labels} />
            <Chips mr={mr} />
          </div>
          <Meta mr={mr} />
        </div>
        {/* A click on a tool or on the badge does not open the merge request. */}
        <div className="pr-actions" onClick={(event) => event.stopPropagation()}>
          <pageDeps.SessionBadge links={links} kind={MR_FILE} text={itemText} />
          <Tools project={source.project} itemText={itemText} prompt={promptOf(source, mr)} mr={mr} />
        </div>
      </div>
    </div>
  );
}
