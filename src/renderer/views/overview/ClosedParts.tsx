// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The pieces of the Session Overview's closed cards that React draws
// (closed.ts puts them in elements it makes): the content of a closed session's
// card, and the label of a group's "+ N older" card. Same elements, classes,
// attributes and text as the classic script session-overview-closed.js built
// with createElement and innerHTML.
//
// A closed card's React root sits on the card's own `div.ov-card.closed`, so its
// children stay the header and the preview, as they were. The card's name, its
// folder, project and launch chips and its dot are written into the header by
// the page (fillOverviewCardHeader, overview.ts), so they are drawn empty and
// stay out of React's props, as OverviewParts.tsx does for a live card. What
// closed.ts owns (the CLI chip, the preview, the count, the time, "+n earlier"
// and whether Resume is off) is props: closed.ts renders again, at once, when one
// of them changes. The session's pull request draws itself.
import type { MouseEvent } from 'react';
import { Icon } from '../../ui/Icon';
import { LaterMark } from '../../ui/LaterMark';
import { PullRequestMark } from '../../ui/PullRequestMark';

/** What a click on a button gives its handler: the button itself (menus hang from it), the click stopped there. */
type ButtonAction = (button: HTMLButtonElement) => void;

const click =
  (action: ButtonAction) =>
  (e: MouseEvent<HTMLButtonElement>): void => {
    e.stopPropagation();
    action(e.currentTarget);
  };

export interface ClosedCardProps {
  sessionId: string;
  /** The CLI's name, and whether the chip is hidden (the groups are CLIs already). */
  cli: string;
  cliHidden: boolean;
  /** The last message; '' shows none. */
  preview: string;
  /** "N messages", or ''. */
  count: string;
  /** When the session was last active. */
  time: string;
  /** "+n earlier", and whether the button shows. */
  earlier: string;
  earlierHidden: boolean;
  /** Resume is under way. */
  resumeDisabled: boolean;
  /** SVG of Resume's play icon and of ⋯ (PICONS). */
  playIcon: string;
  moreIcon: string;
  onResume(): void;
  onMore: ButtonAction;
  onEarlier: ButtonAction;
}

/** The children of a closed card: its header and its preview. */
export function ClosedCard(props: Readonly<ClosedCardProps>) {
  return (
    <>
      <div className="grid-card-header ov-card-header">
        <span className="grid-card-dot stopped" />
        <span className="grid-card-name" />
        <span className="ov-chip ov-chip-folder" />
        <span className="ov-chip ov-chip-project" />
        <span className="ov-chip ov-chip-launch" />
        <span className="ov-chip ov-chip-cli" hidden={props.cliHidden}>
          {props.cli}
        </span>
        <span className="ov-card-spacer" />
        <span className="ov-card-line">
          <span className="ov-card-place" />
        </span>
        <button type="button" className="ov-resume-btn" title="Resume this session here" disabled={props.resumeDisabled} onClick={click(() => props.onResume())}>
          <Icon svg={props.playIcon} />
          <span>Resume</span>
        </button>
        {/* nosemgrep: typescript.react.security.audit.react-dangerouslysetinnerhtml.react-dangerouslysetinnerhtml -- the icon is the app's own SVG (PICONS.dots) */}
        <button type="button" className="ov-btn ov-btn-more" title="More" aria-label="More" onClick={click(props.onMore)} dangerouslySetInnerHTML={{ __html: props.moreIcon }} />
      </div>
      <div className="ov-preview">
        <span className="ov-preview-text" hidden={!props.preview}>
          {props.preview}
        </span>
        <div className="ov-preview-meta">
          <span className="ov-preview-count">{props.count}</span>
          <span className="ov-preview-time">{props.time}</span>
          <PullRequestMark sessionId={props.sessionId} />
          <LaterMark sessionId={props.sessionId} />
          <button type="button" className="ov-earlier-btn" title="Earlier sessions of this conversation" hidden={props.earlierHidden} onClick={click(props.onEarlier)}>
            {props.earlier}
          </button>
        </div>
      </div>
    </>
  );
}

/** The content of a group's "+ N older" card: its label. */
export function OlderCard({ label }: Readonly<{ label: string }>) {
  return <>{label}</>;
}
