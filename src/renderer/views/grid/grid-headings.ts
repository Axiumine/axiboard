// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The project headings of the session grid: each card goes after its project's
// heading, and the headings keep the sidebar's order.
import { createElement } from 'react';
import { mountIsland } from '../../app/mount';
import { shortProjectPath } from '../../ui/utils';
import { GridProjectHeading } from './GridCard';

const HEADING = 'grid-project-heading';

const headings = (container: HTMLElement): HTMLElement[] => Array.from(container.querySelectorAll<HTMLElement>(`.${HEADING}`));

export function createProjectHeading(projectPath: string): HTMLDivElement {
  const heading = document.createElement('div');
  heading.className = HEADING;
  heading.dataset.projectPath = projectPath;
  const text = projectPath ? shortProjectPath(projectPath) : 'Other';
  mountIsland(heading, createElement(GridProjectHeading, { text }), { sync: true });
  return heading;
}

/** Puts a new heading where its project comes in `order`, or at the end. */
function insertHeading(container: HTMLElement, heading: HTMLElement, order: readonly { projectPath: string }[]): void {
  const orderIndex = new Map(order.map((e, i) => [e.projectPath, i]));
  const mine = orderIndex.get(String(heading.dataset.projectPath));
  const next =
    mine === undefined
      ? undefined
      : headings(container).find((h) => {
          const theirs = orderIndex.get(String(h.dataset.projectPath));
          return theirs !== undefined && theirs > mine;
        });
  container.insertBefore(heading, next ?? null);
}

/** Puts `card` after the heading of its project (made if it is not there) and the cards already in that group. */
export function placeInGroup(container: HTMLElement, card: HTMLElement, projectPath: string, order: readonly { projectPath: string }[]): void {
  let heading = headings(container).find((h) => h.dataset.projectPath === projectPath);
  if (!heading) {
    heading = createProjectHeading(projectPath);
    insertHeading(container, heading, order);
  }
  let before = heading.nextElementSibling;
  while (before && !before.classList.contains(HEADING)) before = before.nextElementSibling;
  container.insertBefore(card, before);
}
