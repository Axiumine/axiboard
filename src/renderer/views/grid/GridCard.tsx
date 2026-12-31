// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The pieces of a session grid card that React draws (grid-view.ts puts them
// in elements it makes): the header's dot, name, project and buttons, the
// footer's two spans and a project heading's text. Same elements, classes,
// attributes and text as the legacy grid-view.js built with createElement.
// Each React root sits on the header, footer or heading div itself, so the
// card keeps `header`, the session's terminal element and `footer` as its
// direct children, as the rest of the page expects (the app shell, session-overview.js).
import type { MouseEvent } from 'react';

/** The stop square the Stop button shows (markup of the legacy button). */
const STOP_ICON = '<svg width="10" height="10" viewBox="0 0 12 12" fill="currentColor"><rect x="2" y="2" width="8" height="8" rx="1"/></svg>';

export interface GridCardHeaderProps {
  sessionId: string;
  displayName: string;
  shortProject: string;
  /** The session's pty runs: the Stop button shows. */
  running: boolean;
  /** SVG of the Commands button; null when the session has no command palette. */
  commandsIcon: string | null;
  /** The Improve button; null for a terminal or a page without the prompt improver. */
  improve: { icon: string; visible: boolean } | null;
  onStop: () => void;
  onCommands: (button: HTMLButtonElement) => void;
  onImprove: (button: HTMLButtonElement) => void;
}

export function GridCardHeader(props: Readonly<GridCardHeaderProps>) {
  const { sessionId, commandsIcon, improve } = props;
  const click = (action: (button: HTMLButtonElement) => void) => (e: MouseEvent<HTMLButtonElement>) => {
    e.stopPropagation();
    action(e.currentTarget);
  };
  return (
    <>
      <span className="grid-card-dot" />
      <span className="grid-card-name">{props.displayName}</span>
      <span className="grid-card-project">{props.shortProject}</span>
      {/* nosemgrep: typescript.react.security.audit.react-dangerouslysetinnerhtml.react-dangerouslysetinnerhtml -- the icon is the app's own SVG (ICONS.commands) */}
      {commandsIcon !== null && <button className="grid-card-commands-btn" title="Commands" aria-label="Commands" onClick={click(props.onCommands)} dangerouslySetInnerHTML={{ __html: commandsIcon }} />}
      {/* nosemgrep: typescript.react.security.audit.react-dangerouslysetinnerhtml.react-dangerouslysetinnerhtml -- the icon is the app's own SVG (ICONS.sparkle) */}
      {improve && <button className="grid-card-improve-btn" title="Improve prompt" aria-label="Improve prompt" data-session-id={sessionId} style={{ display: improve.visible ? '' : 'none' }} onClick={click(props.onImprove)} dangerouslySetInnerHTML={{ __html: improve.icon }} />}
      <button className="grid-card-stop-btn" title="Stop session" style={{ display: props.running ? '' : 'none' }} onClick={click(() => props.onStop())} dangerouslySetInnerHTML={{ __html: STOP_ICON }} />
    </>
  );
}

/** The footer: the status span (the shell fills it) and the time span. */
export function GridCardFooter({ time }: Readonly<{ time: string }>) {
  return (
    <>
      <span />
      <span>{time}</span>
    </>
  );
}

/** A project heading's text. */
export function GridProjectHeading({ text }: Readonly<{ text: string }>) {
  return <>{text}</>;
}
