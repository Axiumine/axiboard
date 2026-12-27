// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The small pieces the GitLab Issues view draws everywhere that the GitHub one does not have: the
// emoji of the awards, the confidential mark, the tools of an issue's address and its Start button.
import type { ReactElement } from 'react';
import { PICONS } from '../../../ui/icons';
import { Svg } from '../../issues/parts';
import { pageDeps } from '../page-deps';
import type { GitlabProject } from '../page-deps';
import { issueKey, issuePrompt } from './model';
import type { Issue, IssuesTarget } from './model';

export { Icon, Label, NoticeLine, StateBadge, Svg, stateMark } from '../../issues/parts';

/** The awards GitLab's menu offers, by name: the emoji and the words. */
export const REACTIONS: readonly [name: string, emoji: string, words: string][] = [
  ['thumbsup', '👍', '+1'],
  ['thumbsdown', '👎', '-1'],
  ['smile', '😄', 'Smile'],
  ['tada', '🎉', 'Tada'],
  ['confused', '😕', 'Confused'],
  ['heart', '❤️', 'Heart'],
  ['rocket', '🚀', 'Rocket'],
  ['eyes', '👀', 'Eyes'],
];

/** The emoji of an award, or its name between colons when it is not one of the menu's. */
export const emojiOf = (name: string): string => REACTIONS.find(([known]) => known === name)?.[1] ?? `:${name}:`;

export const ConfidentialMark = (): ReactElement => (
  <span className="pr-assoc iss-confidential" title="Only the project's members can see this issue">
    Confidential
  </span>
);

/** Where an issue is: the project, the repository's folder and the GitLab project. */
export interface IssueSource {
  project: GitlabProject;
  repoPath: string;
  target: IssuesTarget;
}

/** The tools of an issue's address and its Start button, on a row and on its page. */
export function IssueTools({ source, issue }: Readonly<{ source: IssueSource; issue: Pick<Issue, 'number' | 'title' | 'url'> }>): ReactElement {
  const title = `#${issue.number} ${issue.title}`;
  const inside = /^https:\/\//i.test(issue.url);
  const tool = (act: string, label: string, icon: string, run: () => void): ReactElement => (
    <button
      key={act}
      type="button"
      className="ws-btn ws-btn--sm ws-btn--icon"
      data-act={act}
      title={label}
      aria-label={`${label} (#${issue.number})`}
      onClick={(event) => {
        event.stopPropagation();
        run();
      }}
    >
      <Svg className="iss-icon" html={icon} />
    </button>
  );
  const start = (event: { stopPropagation(): void; currentTarget: Element }): void => {
    event.stopPropagation();
    const item = { itemText: issueKey(source.target.path, issue.number), prompt: issuePrompt(source.target, issue, source.repoPath) };
    pageDeps.startMenu(source.project, 'gitlab-issues', item, event.currentTarget);
  };
  return (
    <>
      <span className="pr-link-tools" role="group" aria-label={`Issue #${issue.number} on GitLab`}>
        {tool('copy-url', `Copy the address: ${issue.url}`, PICONS.link(13), () => {
          void window.api.writeClipboard(issue.url);
        })}
        {inside ? tool('view', 'Open here', PICONS.panel(13), () => pageDeps.openHere(issue.url, title)) : null}
        {inside
          ? tool('window', 'Open in a window of its own', PICONS.popOut(13), () => {
              void window.api.openWebWindow(issue.url, title);
            })
          : null}
        {tool('browser', 'Open in the browser', PICONS.globe(13), () => {
          void window.api.openExternal(issue.url);
        })}
      </span>
      <button type="button" className="ws-item-start" title="Start a session on this issue" aria-label={`Start a session on issue #${issue.number}`} onClick={start}>
        <Svg className="iss-icon" html={PICONS.play(10)} />
      </button>
    </>
  );
}
