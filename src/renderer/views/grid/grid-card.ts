// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A card of the session grid as DOM: the elements React draws the header's and
// the footer's content in, around the place of the session's terminal, and what
// a press on them does.
import { createElement } from 'react';
import type { ComponentProps, ReactElement } from 'react';
import { mountIsland } from '../../app/mount';
import { GridCardFooter, GridCardHeader } from './GridCard';

export type CardHeaderProps = ComponentProps<typeof GridCardHeader>;

/** The card, still empty, and the two parts that go around the terminal. */
export type CardParts = { card: HTMLDivElement; header: HTMLDivElement; footer: HTMLDivElement };

function island(className: string, content: ReactElement): HTMLDivElement {
  const part = document.createElement('div');
  part.className = className;
  mountIsland(part, content, { sync: true });
  return part;
}

export function createCard(sessionId: string, headerProps: CardHeaderProps, time: string): CardParts {
  const card = document.createElement('div');
  card.className = 'grid-card';
  card.dataset.sessionId = sessionId;
  // Header: React draws its content (dot, name, project, buttons) inside it.
  const header = island('grid-card-header', createElement(GridCardHeader, headerProps));
  const footer = island('grid-card-footer', createElement(GridCardFooter, { time }));
  return { card, header, footer };
}

export interface CardActions {
  /** A press on the header or the footer. */
  select: () => void;
  /** A double press on the header. */
  expand: () => void;
  /** The terminal got the focus. */
  focused: () => void;
}

export function listenToCard({ header, footer }: CardParts, terminal: HTMLElement, actions: CardActions): void {
  const press = (e: Event): void => {
    e.stopPropagation();
    actions.select();
  };
  // Click header or footer to focus
  header.addEventListener('mousedown', press);
  // Double-click header to switch to full terminal view
  header.addEventListener('dblclick', (e) => {
    e.stopPropagation();
    actions.expand();
  });
  footer.addEventListener('mousedown', press);
  // Clicking/focusing the terminal area also selects the card
  terminal.addEventListener('focusin', actions.focused);
}
