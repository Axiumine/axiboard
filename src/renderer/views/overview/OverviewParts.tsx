// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The pieces of the Session Overview page that React draws (overview.ts puts them
// in elements it makes): the page header's title, count, filter chips, pager and
// New session button, a group header's arrow, name and count, and a card's
// header buttons and footer. Same elements, classes, attributes and text as the
// classic script session-overview.js built with createElement and innerHTML.
// Each React root sits on the header, group header or footer div itself (as
// GridCard.tsx's do), so the page keeps `.ov-header`, `.ov-group-header`, a
// card's header, its terminal's container and its footer as direct children of
// the elements it moves, and the other scripts that add to them (the hand tool
// beside the pager, a group's + and ⋯ and its repository link, the closed
// cards' header) still find them. What other code writes into these elements
// after they are drawn (a card's name and chips, the running dot, the Stop
// button, the footer's two spans) stays out of React's props: a card's header
// and footer are drawn once.
import { ContextFact } from '../session-header/session-facts';
import type { MouseEvent } from 'react';
import { AwaitingMark } from '../../ui/AwaitingMark';
import { ContextMeter } from '../../ui/ContextMeter';
import { Icon } from '../../ui/Icon';
import { ICONS } from '../../ui/icons';
import { LaterMark } from '../../ui/LaterMark';
import { PullRequestMark } from '../../ui/PullRequestMark';
import { QuietMark } from '../../ui/QuietMark';

/** What a click on a button gives its handler: the button itself (menus hang from it), the click stopped there. */
type ButtonAction = (button: HTMLButtonElement) => void;

const click =
  (action: ButtonAction) =>
  (e: MouseEvent<HTMLButtonElement>): void => {
    e.stopPropagation();
    action(e.currentTarget);
  };

// ---- The page header ----

/** A filter that hides sessions, shown as a chip: its label and what takes it off. */
export interface OverviewChip {
  label: string;
  onClear(): void;
}

export interface OverviewHeaderProps {
  /** "N sessions · M running". */
  count: string;
  chips: OverviewChip[];
  /** The pager is hidden unless the page is paged and has more than one. */
  pagerHidden: boolean;
  pageLabel: string;
  prevDisabled: boolean;
  nextDisabled: boolean;
  /** A project's page has the project header's New session, and no title of its own. */
  newHidden: boolean;
  /** None on the page, or a window that opens no other for a session. */
  popOutHidden: boolean;
  titleHidden: boolean;
  onPrev(): void;
  onNext(): void;
  onNew(button: HTMLButtonElement): void;
  /** Every session on screen, each in a window of its own. */
  onPopOut(): void;
}

const POP_OUT_ALL = 'Open the sessions shown here, each in a window of its own';

/** New session, and after it every session on screen in windows of their own. */
function SessionButtons(props: Readonly<OverviewHeaderProps>) {
  return (
    <>
      <button type="button" className="ov-new-btn" hidden={props.newHidden} onClick={(e) => props.onNew(e.currentTarget)}>
        + New session
      </button>
      <button type="button" className="ov-pop-out-all" title={POP_OUT_ALL} aria-label={POP_OUT_ALL} hidden={props.popOutHidden} onClick={() => props.onPopOut()}>
        <Icon svg={ICONS.popOut(13)} />
      </button>
    </>
  );
}

/** The children of `.ov-header`. */
export function OverviewHeaderBar(props: Readonly<OverviewHeaderProps>) {
  return (
    <>
      <span className="ov-title" hidden={props.titleHidden}>
        Session Overview
      </span>
      <span className="ov-count">{props.count}</span>
      <div className="ov-chips">
        {props.chips.map((chip, i) => (
          <span key={`${i}:${chip.label}`} className="ov-filter-chip">
            {chip.label}
            <button type="button" className="ov-filter-chip-clear" title={`Remove the filter ${chip.label}`} aria-label={`Remove the filter ${chip.label}`} onClick={() => chip.onClear()}>
              ×
            </button>
          </span>
        ))}
      </div>
      <div className="ov-pager" hidden={props.pagerHidden}>
        <button type="button" className="ov-pager-prev" title="Previous page" aria-label="Previous page" disabled={props.prevDisabled} onClick={() => props.onPrev()}>
          &lsaquo;
        </button>
        <span className="ov-pager-label">{props.pageLabel}</span>
        <button type="button" className="ov-pager-next" title="Next page" aria-label="Next page" disabled={props.nextDisabled} onClick={() => props.onNext()}>
          &rsaquo;
        </button>
      </div>
      <SessionButtons {...props} />
    </>
  );
}

// ---- A group's header ----

export interface OverviewGroupHeaderProps {
  name: string;
  count: string;
}

/** The children of `.ov-group-header`: the arrow, the name and the number of sessions. */
export function OverviewGroupHeader({ name, count }: Readonly<OverviewGroupHeaderProps>) {
  return (
    <>
      <span className="ov-group-arrow">&#9660;</span>
      <span className="ov-group-name">{name}</span>
      <span className="ov-group-count">{count}</span>
    </>
  );
}

// ---- A card ----

/** The Maximize, Split and ⋯ icons and the Stop square (markup of the legacy buttons). */
export interface OverviewCardIcons {
  split: string;
  maximize: string;
  stop: string;
  more: string;
}

export interface OverviewCardHeaderProps {
  sessionId: string;
  icons: OverviewCardIcons;
  /** SVG of the Commands button; null when the session has no command palette. */
  commandsIcon: string | null;
  /** The Improve button; null for a terminal or a page without the prompt improver. */
  improve: { icon: string; visible: boolean } | null;
  /** The pty runs: the Stop button shows. */
  running: boolean;
  /** Open in new window and Split show once the scripts that provide them have loaded. */
  popOutHidden: boolean;
  splitHidden: boolean;
  /** The pop-out icon. */
  popOutIcon: string;
  onCommands: ButtonAction;
  onImprove: ButtonAction;
  onPopOut: ButtonAction;
  onSplit: ButtonAction;
  onMaximize: ButtonAction;
  onStop: ButtonAction;
  onMore: ButtonAction;
}

/** The session's Commands palette and the prompt improver, when it has them. */
function PromptButtons({ commandsIcon, improve, sessionId, onCommands, onImprove }: Readonly<OverviewCardHeaderProps>) {
  return (
    <>
      {/* nosemgrep: typescript.react.security.audit.react-dangerouslysetinnerhtml.react-dangerouslysetinnerhtml -- the icon is the app's own SVG (ICONS.commands) */}
      {commandsIcon !== null && <button type="button" className="grid-card-commands-btn" title="Commands" aria-label="Commands" onClick={click(onCommands)} dangerouslySetInnerHTML={{ __html: commandsIcon }} />}
      {/* nosemgrep: typescript.react.security.audit.react-dangerouslysetinnerhtml.react-dangerouslysetinnerhtml -- the icon is the app's own SVG (ICONS.sparkle) */}
      {improve && <button type="button" className="grid-card-improve-btn" title="Improve prompt" aria-label="Improve prompt" data-session-id={sessionId} style={{ display: improve.visible ? '' : 'none' }} onClick={click(onImprove)} dangerouslySetInnerHTML={{ __html: improve.icon }} />}
    </>
  );
}

/** Where the card goes: a window of its own, a split, the whole page. */
function PlaceButtons(props: Readonly<OverviewCardHeaderProps>) {
  return (
    <>
      {/* nosemgrep: typescript.react.security.audit.react-dangerouslysetinnerhtml.react-dangerouslysetinnerhtml -- the icon is the app's own SVG (ICONS.popOut) */}
      <button type="button" className="ov-btn ov-btn-window" title="Open in new window" aria-label="Open in new window" hidden={props.popOutHidden} onClick={click(props.onPopOut)} dangerouslySetInnerHTML={{ __html: props.popOutIcon }} />
      {/* nosemgrep: typescript.react.security.audit.react-dangerouslysetinnerhtml.react-dangerouslysetinnerhtml -- the icon is the app's own SVG, a constant (OV_ICONS.split) */}
      <button type="button" className="ov-btn ov-btn-split" title="Split" aria-label="Split" hidden={props.splitHidden} onClick={click(props.onSplit)} dangerouslySetInnerHTML={{ __html: props.icons.split }} />
      {/* nosemgrep: typescript.react.security.audit.react-dangerouslysetinnerhtml.react-dangerouslysetinnerhtml -- the icon is the app's own SVG, a constant (OV_ICONS.maximize) */}
      <button type="button" className="ov-btn ov-btn-max" title="Maximize" aria-label="Maximize" onClick={click(props.onMaximize)} dangerouslySetInnerHTML={{ __html: props.icons.maximize }} />
    </>
  );
}

/** The line under a card's title: where the session is (written by the page) and its context. What it waits for is said by the sheet. */
function CardLine({ sessionId }: Readonly<{ sessionId: string }>) {
  return (
    <span className="ov-card-line">
      <span className="ov-card-place" />
      <ContextFact sessionId={() => sessionId} />
    </span>
  );
}

/** The children of a live card's `.ov-card-header`; the name, the chips and the dot's state are written into it by the page. */
export function OverviewCardHeader(props: Readonly<OverviewCardHeaderProps>) {
  const { icons } = props;
  return (
    <>
      <span className="grid-card-dot" />
      <span className="grid-card-name" />
      <span className="ov-chip ov-chip-folder" />
      <span className="ov-chip ov-chip-project" />
      <span className="ov-chip ov-chip-launch" />
      <span className="ov-card-spacer" />
      <CardLine sessionId={props.sessionId} />
      <PromptButtons {...props} />
      <PlaceButtons {...props} />
      {/* nosemgrep: typescript.react.security.audit.react-dangerouslysetinnerhtml.react-dangerouslysetinnerhtml -- the icon is the app's own SVG, a constant (OV_ICONS.stop) */}
      <button type="button" className="grid-card-stop-btn" title="Stop session" aria-label="Stop session" style={{ display: props.running ? '' : 'none' }} onClick={click(props.onStop)} dangerouslySetInnerHTML={{ __html: icons.stop }} />
      {/* nosemgrep: typescript.react.security.audit.react-dangerouslysetinnerhtml.react-dangerouslysetinnerhtml -- the icon is the app's own SVG (PICONS.dots) */}
      <button type="button" className="ov-btn ov-btn-more" title="More" aria-label="More" onClick={click(props.onMore)} dangerouslySetInnerHTML={{ __html: icons.more }} />
    </>
  );
}

/**
 * The children of a card's `.grid-card-footer`: the status span (the shell fills it), the time span (the page does) and
 * the session's context, silence, what it awaits and pull request. The footer is drawn once: `sessionId` says the id the card's session has now.
 */
export function OverviewCardFooter({ sessionId }: Readonly<{ sessionId: () => string }>) {
  return (
    <>
      <span />
      <span />
      <ContextMeter sessionId={sessionId} />
      <QuietMark sessionId={sessionId} />
      <AwaitingMark sessionId={sessionId} />
      <PullRequestMark sessionId={sessionId} />
      <LaterMark sessionId={sessionId} />
    </>
  );
}
