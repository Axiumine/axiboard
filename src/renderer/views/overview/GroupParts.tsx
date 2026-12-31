// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The + and ⋯ of a folder's or a project's group header in the Session Overview
// (groups.ts): two buttons, drawn by React into the `span.ov-group-actions` that
// groups.ts appends to the header. Same buttons, classes, attributes and icons
// as the classic script session-overview-groups.js built through
// overviewHeaderButton: a click stops there (the header's own click folds the
// group) and gives the handler the button itself, which the menus and popovers
// hang from.
import type { MouseEvent } from 'react';

type ButtonAction = (button: HTMLButtonElement) => void;

const click =
  (action: ButtonAction) =>
  (e: MouseEvent<HTMLButtonElement>): void => {
    e.stopPropagation();
    action(e.currentTarget);
  };

export interface GroupActionsProps {
  /** SVG of the + and of the ⋯ (PICONS). */
  newIcon: string;
  moreIcon: string;
  onNew: ButtonAction;
  onMore: ButtonAction;
}

/** The children of `.ov-group-actions`: New session and More. */
export function GroupActions({ newIcon, moreIcon, onNew, onMore }: Readonly<GroupActionsProps>) {
  return (
    <>
      {/* nosemgrep: typescript.react.security.audit.react-dangerouslysetinnerhtml.react-dangerouslysetinnerhtml -- the icon is the app's own SVG (PICONS.plus) */}
      <button type="button" className="ov-group-btn ov-group-new" title="New session" aria-label="New session" onClick={click(onNew)} dangerouslySetInnerHTML={{ __html: newIcon }} />
      {/* nosemgrep: typescript.react.security.audit.react-dangerouslysetinnerhtml.react-dangerouslysetinnerhtml -- the icon is the app's own SVG (PICONS.dots) */}
      <button type="button" className="ov-group-btn ov-group-more" title="More" aria-label="More" onClick={click(onMore)} dangerouslySetInnerHTML={{ __html: moreIcon }} />
    </>
  );
}
