// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Where each card of the session map goes: a column for each step, what ends a chain one under the other, and who started
// others halfway down them.
import type { SeenNode, SeenRoot } from './filters';
import type { MapSession } from './types';

const CARD_WIDTH = 300;
const ORIGIN_WIDTH = 132;
const ORIGIN_HEIGHT = 34;
const HEIGHTS: Readonly<Record<SeenNode['node']['kind'], number>> = { session: 122, question: 92, thing: 58 };
const VEILED_HEIGHT = 34;
const BETWEEN_COLUMNS = 104;
const BETWEEN_CARDS = 20;
const AFTER_TREE = 12;
const TITLE_HEIGHT = 46;
const AFTER_PROJECT = 26;
const FIRST_COLUMN = ORIGIN_WIDTH + 57;

interface PlacedCard {
  seen: SeenNode;
  x: number;
  y: number;
  height: number;
}
/** Who started the first session of a tree, at its left. */
interface PlacedOrigin {
  root: SeenRoot;
  owner: MapSession;
  y: number;
}
interface PlacedLine {
  /** Null from the origin of a tree. */
  from: PlacedCard | null;
  to: PlacedCard;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}
interface PlacedProject {
  project: MapSession['project'];
  y: number;
  sessions: number;
  isDimmed: boolean;
}
interface MapLayout {
  cards: PlacedCard[];
  origins: PlacedOrigin[];
  lines: PlacedLine[];
  projects: PlacedProject[];
  width: number;
  height: number;
}

const middle = ({ y, height }: PlacedCard): number => y + height / 2;
const lineBetween = (from: PlacedCard, to: PlacedCard): PlacedLine => ({ from, to, x1: from.x + CARD_WIDTH, y1: middle(from), x2: to.x, y2: middle(to) });

/** One tree from `top` down: its first card, all of them, and where it ends. */
function placeTree(root: SeenNode, top: number): { first: PlacedCard; cards: PlacedCard[]; lines: PlacedLine[]; bottom: number } {
  const cards: PlacedCard[] = [];
  const links: [PlacedCard, PlacedCard][] = [];
  let next = top;
  const place = (seen: SeenNode, column: number): PlacedCard => {
    const start = next;
    const index = cards.length;
    const height = seen.isVeiled ? VEILED_HEIGHT : HEIGHTS[seen.node.kind];
    const card: PlacedCard = { seen, x: FIRST_COLUMN + column * (CARD_WIDTH + BETWEEN_COLUMNS), y: start, height };
    cards.push(card);
    const children = seen.children.map((child) => place(child, column + 1));
    const [first] = children;
    const last = children.at(-1);
    if (first && last) card.y = (middle(first) + middle(last)) / 2 - height / 2;
    // Over one low child alone a card is the higher of the two: all of it goes down, not to cover what is above.
    const above = Math.max(0, start - card.y);
    for (const mine of cards.slice(index)) mine.y += above;
    next = Math.max(next + above, card.y + height + BETWEEN_CARDS);
    for (const child of children) links.push([card, child]);
    return card;
  };
  const first = place(root, 0);
  return { first, cards, lines: links.map(([from, to]) => lineBetween(from, to)), bottom: next };
}

interface ProjectRoots {
  project: MapSession['project'];
  roots: SeenRoot[];
}

/** The trees of each project, in the order its first one comes; the sessions of none are last. */
function byProject(roots: readonly SeenRoot[]): ProjectRoots[] {
  const groups = new Map<string | null, ProjectRoots>();
  for (const root of roots) {
    const { project } = root.seen.node.owner;
    const group = groups.get(project.id);
    if (group) group.roots.push(root);
    else groups.set(project.id, { project, roots: [root] });
  }
  const ofNone = groups.get(null);
  const ofProjects = [...groups.values()].filter((group) => group !== ofNone);
  return ofNone ? [...ofProjects, ofNone] : ofProjects;
}

const isCounted = ({ seen }: PlacedCard): boolean => seen.node.kind === 'session' && !seen.isVeiled;

/** The whole map: the trees of each project under its name. */
function layoutMap(roots: readonly SeenRoot[]): MapLayout {
  const map: MapLayout = { cards: [], origins: [], lines: [], projects: [], width: 0, height: 0 };
  let y = 0;
  for (const { project, roots: group } of byProject(roots)) {
    const title = y;
    const start = map.cards.length;
    y += TITLE_HEIGHT;
    for (const root of group) {
      const { first, cards, lines, bottom } = placeTree(root.seen, y);
      map.cards.push(...cards);
      map.lines.push({ from: null, to: first, x1: ORIGIN_WIDTH, y1: middle(first), x2: first.x, y2: middle(first) }, ...lines);
      map.origins.push({ root, owner: root.seen.node.owner, y: middle(first) - ORIGIN_HEIGHT / 2 });
      y = bottom + AFTER_TREE;
    }
    y += AFTER_PROJECT;
    const mine = map.cards.slice(start);
    map.projects.push({ project, y: title, sessions: mine.filter(isCounted).length, isDimmed: mine.every(({ seen }) => seen.isDimmed || seen.isVeiled) });
  }
  const right = map.cards.map(({ x }) => x + CARD_WIDTH);
  return { ...map, width: Math.max(0, ...right), height: y };
}

export { CARD_WIDTH, ORIGIN_HEIGHT, ORIGIN_WIDTH, byProject, layoutMap };
export type { MapLayout, PlacedCard, PlacedLine, PlacedOrigin, PlacedProject };
