// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The types of the Session Overview's closed cards (closed.ts).
import type { OverviewSession } from './overview';

/** A closed card of the model: the card of a session, or of the earlier ones of its slug too. */
export interface ClosedModelCard {
  id: string;
  kind?: undefined;
  session: OverviewSession;
  sortTime?: number;
  earlier?: number;
  earlierIds?: string[];
}

/** A group's "+ N older" card. */
export interface OlderModelCard {
  kind: 'older';
  groupKey: string;
  count: number;
}

export type DrawnModelCard = ClosedModelCard | OlderModelCard;

export interface ClosedPrefs {
  group: { by: string };
}

/** A card while drawn: its element and the model's card. */
interface DrawnClosed {
  el: HTMLElement;
  card: ClosedModelCard;
}

/** What getSessionPreviews said for a session: the text, for which `modified`, and when. */
interface KeptPreview {
  modified: string | undefined;
  text: string;
  at: number;
}
export type Previews = Map<string, KeptPreview>;

export interface ClosedState {
  cards: Map<string, DrawnClosed>;
  olderCards: Map<string, HTMLButtonElement>;
  previews: Previews;
  asking: Set<string>;
  queue: Map<string, string | undefined>;
  inView: Set<string>;
  resuming: Set<string>;
  observer: IntersectionObserver | null;
  timer: ReturnType<typeof setTimeout> | 0;
}
