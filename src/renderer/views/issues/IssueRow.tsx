// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// One issue of the list: its state, title and labels, who opened it and when, its milestone and comments, the
// sessions started on it, the tools of its address and Start, as a todo has it. A click opens its page.
import type { KeyboardEvent, ReactElement } from 'react';
import { PICONS } from '../../ui/icons';
import { useIssueFactoryKey } from '../factory/issue-key';
import { relative } from '../pull-requests/commits-checks-helpers';
import { PrLinkTools } from '../pull-requests/list';
import { issueKey, issuePrompt } from './model';
import type { Issue } from './model';
import { pageDeps } from './page-deps';
import type { IssueLink, IssuesProject } from './page-deps';
import { Label, Svg, stateMark } from './parts';

/** Where an issue is: the project, the repository's folder and name. */
export interface IssueSource {
  project: IssuesProject;
  repoPath: string;
  nameWithOwner: string;
}

function whenText(issue: Pick<Issue, 'state' | 'stateReason' | 'createdAt' | 'closedAt'>): string {
  if (issue.state !== 'CLOSED') return `opened ${relative(issue.createdAt, new Date())}`;
  return `${issue.stateReason === 'NOT_PLANNED' ? 'closed as not planned' : 'closed'} ${relative(issue.closedAt, new Date())}`;
}

function Meta({ issue }: Readonly<{ issue: Issue }>): ReactElement {
  return (
    <div className="pr-meta">
      <span className="pr-number">#{issue.number}</span>
      <span>{`${issue.author} · ${whenText(issue)}`}</span>
      {issue.milestone ? <span>{`milestone ${issue.milestone.title}`}</span> : null}
      {issue.comments ? <span>{`${issue.comments} comment${issue.comments === 1 ? '' : 's'}`}</span> : null}
      {issue.assignees.length ? <span>{`assigned to ${issue.assignees.map((person) => person.login).join(', ')}`}</span> : null}
    </div>
  );
}

/** The tools of an issue's address and its Start button, on a row and on its page. */
export function IssueTools({ source, issue }: Readonly<{ source: IssueSource; issue: Pick<Issue, 'number' | 'title' | 'url'> }>): ReactElement {
  const title = `#${issue.number} ${issue.title}`;
  // The factory's key, when it could build this issue: the Start menu then has "Build with the factory" (start-menu.ts).
  const factoryKey = useIssueFactoryKey(source.project.id, source.repoPath, issue.number);
  const live = {
    copyUrl: () => {
      void window.api.writeClipboard(issue.url);
    },
    openHere: () => pageDeps.openHere(issue.url, title),
    openWindow: () => {
      void window.api.openWebWindow(issue.url, title);
    },
    openBrowser: () => {
      void window.api.openExternal(issue.url);
    },
  };
  const start = (event: { stopPropagation(): void; currentTarget: Element }): void => {
    event.stopPropagation();
    const item = { itemText: issueKey(source.nameWithOwner, issue.number), prompt: issuePrompt(source.nameWithOwner, issue, source.repoPath) };
    pageDeps.startMenu(source.project, item, event.currentTarget);
  };
  return (
    <>
      <PrLinkTools pr={issue} icons={PICONS} live={live} noun="Issue" />
      <button type="button" className="ws-item-start" title="Start a session on this issue" aria-label={`Start a session on issue #${issue.number}`} data-factory-key={factoryKey ?? undefined} onClick={start}>
        <Svg className="iss-icon" html={PICONS.play(10)} />
      </button>
    </>
  );
}

export function IssueRow({ source, issue, links, onOpen }: Readonly<{ source: IssueSource; issue: Issue; links: IssueLink[]; onOpen: () => void }>): ReactElement {
  const mark = stateMark(issue);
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
            {issue.labels.map((label) => (
              <Label key={label.id || label.name} label={label} />
            ))}
          </div>
          <Meta issue={issue} />
        </div>
        {/* A click on a tool or on the badge does not open the issue. */}
        <div className="pr-actions" onClick={(event) => event.stopPropagation()}>
          <pageDeps.Badge links={links} itemText={issueKey(source.nameWithOwner, issue.number)} />
          <IssueTools source={source} issue={issue} />
        </div>
      </div>
    </div>
  );
}
