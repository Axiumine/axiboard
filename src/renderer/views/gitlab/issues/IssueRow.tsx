// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// One issue of the list: its state, title and labels, who opened it and when, its milestone, comments and due date, the
// sessions started on it, the tools of its address and Start, as a todo has it. A click opens its page.
import type { KeyboardEvent, ReactElement } from 'react';
import { relative } from '../../pull-requests/commits-checks-helpers';
import { pageDeps } from '../page-deps';
import type { GitlabLink } from '../page-deps';
import { issueKey } from './model';
import type { Issue } from './model';
import { ConfidentialMark, IssueTools, Label, Svg, stateMark } from './parts';
import type { IssueSource } from './parts';

/** The most labels a row shows: the title keeps its room, and the rest are named in the chip after them. */
export const MAX_ROW_LABELS = 3;

const plural = (count: number, noun: string): string => `${count} ${noun}${count === 1 ? '' : 's'}`;

function whenText(issue: Pick<Issue, 'state' | 'createdAt' | 'closedAt'>): string {
  return issue.state === 'CLOSED' ? `closed ${relative(issue.closedAt, new Date())}` : `opened ${relative(issue.createdAt, new Date())}`;
}

function Meta({ issue }: Readonly<{ issue: Issue }>): ReactElement {
  return (
    <div className="pr-meta">
      <span className="pr-number">#{issue.number}</span>
      <span>{`${issue.author} · ${whenText(issue)}`}</span>
      {issue.milestone ? <span>{`milestone ${issue.milestone.title}`}</span> : null}
      {issue.comments ? <span>{plural(issue.comments, 'comment')}</span> : null}
      {issue.mergeRequests ? <span>{plural(issue.mergeRequests, 'merge request')}</span> : null}
      {issue.dueDate ? <span>{`due ${issue.dueDate}`}</span> : null}
      {issue.assignees.length ? <span>{`assigned to ${issue.assignees.map((person) => person.login).join(', ')}`}</span> : null}
    </div>
  );
}

/** The "+N" after the labels a row shows: its title lists the ones left out. */
function MoreLabels({ labels }: Readonly<{ labels: Issue['labels'] }>): ReactElement {
  return <span className="pr-label iss-more-labels" title={labels.map((label) => label.name).join(', ')}>{`+${labels.length}`}</span>;
}

export function IssueRow({ source, issue, links, onOpen }: Readonly<{ source: IssueSource; issue: Issue; links: GitlabLink[]; onOpen: () => void }>): ReactElement {
  const mark = stateMark({ state: issue.state, stateReason: null });
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>): void => {
    if (event.target !== event.currentTarget || (event.key !== 'Enter' && event.key !== ' ')) return;
    event.preventDefault();
    onOpen();
  };
  return (
    <div className="pr-item iss-item" data-issue={issue.number}>
      <div className="pr-row iss-row" role="button" tabIndex={0} onClick={onOpen} onKeyDown={onKeyDown}>
        <Svg className={`pr-state pr-state--${mark.tone}`} html={mark.icon} />
        <div className="pr-main">
          <div className="pr-line">
            <span className="pr-title" title={issue.title}>
              {issue.title}
            </span>
            {issue.confidential ? <ConfidentialMark /> : null}
            {issue.labels.slice(0, MAX_ROW_LABELS).map((label) => (
              <Label key={label.name} label={label} />
            ))}
            {issue.labels.length > MAX_ROW_LABELS ? <MoreLabels labels={issue.labels.slice(MAX_ROW_LABELS)} /> : null}
          </div>
          <Meta issue={issue} />
        </div>
        {/* A click on a tool or on the badge does not open the issue. */}
        <div className="pr-actions" onClick={(event) => event.stopPropagation()}>
          <pageDeps.SessionBadge links={links} kind="gitlab-issues" text={issueKey(source.target.path, issue.number)} />
          <IssueTools source={source} issue={issue} />
        </div>
      </div>
    </div>
  );
}
