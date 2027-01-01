// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The keys of the Session Overview. While the card in front is live its terminal takes every key, as on the desktop:
// the page is then reached by its commands (the palette, and the keys after the prefix). On a closed card, a row or an
// empty page the plain keys work too.
import { tileNeighbor } from '@axiboard/shared/tile-layout';
import type { KeyBinding } from '../../ui/contract';
import type { Command } from '../../ui/palette-model';
import { change, dismiss, dock, endSearch, expand, filterAndView, fold, leaveOut, maximize, newSession, open, restore, resume, select, splitCard, stopResults, undock, type PageContext } from './actions';
import { dockedIds } from './dock';
import { neighbor, type Arranged, type Side } from './layout';
import { resort } from './memory';
import { standsFor } from './menu';
import { isGrouped, type Item, type Shown } from './model';

/** What the cursor is on, and how it is seen. */
export interface Front {
  readonly key: string | null;
  /** The card or row in front; none for a docked session. */
  readonly item: Item | undefined;
  /** Its session, when it is on one. */
  readonly sessionId: string | null;
  /** That session runs: its terminal has the keys. */
  readonly live: boolean;
}

export interface Page {
  readonly context: PageContext;
  readonly front: Front;
  /** Where the last draw put everything. */
  readonly drawn: { readonly current: Arranged };
  readonly menu: (sessionId: string) => void;
  /** The actions of a folder's or a project's group; undefined for a group of another kind. */
  readonly groupMenu: (group: Shown) => (() => void) | undefined;
  /** Opens the search field. */
  readonly search: () => void;
}

const itemsOf = ({ context }: Page): Item[] => context.overview.groups.flatMap((group) => group.items);

const docked = ({ context }: Page): string[] => dockedIds(context.overview.dock);

/** While a card fills the page the others are out of sight: nothing moves to them, as on the desktop. */
const filled = ({ context }: Page): boolean => context.overview.state.maximized !== null;

/** Any area: only its proportions say which pane touches which. */
const UNIT = { x: 0, y: 0, width: 1, height: 1 };

/** The docked pane that way of a docked one; else the card that way, or, past the cards on the left or above, a pane. */
function move(page: Page, side: Side): void {
  if (filled(page)) return;
  const { key } = page.front;
  const pane = tileNeighbor(page.context.overview.dock, UNIT, String(key), side);
  const card = neighbor(page.drawn.current, key, side);
  const beside = side === 'left' || side === 'up' ? docked(page)[0] : undefined;
  const to = pane ?? card ?? beside;
  if (to !== undefined) select(page.context, to);
}

export function turn(page: Page, step: -1 | 1): void {
  if (filled(page)) return;
  const key = step > 0 ? page.drawn.current.next : page.drawn.current.previous;
  if (key) select(page.context, key);
}

/** Through every session of the page in order, the docked ones first. */
function cycle(page: Page, step: number): void {
  if (filled(page)) return;
  const cards = itemsOf(page).flatMap((item) => (item.kind === 'card' ? [item.key] : []));
  const keys = [...docked(page), ...cards];
  const at = keys.indexOf(page.front.key ?? '');
  const key = keys[at < 0 ? 0 : (at + step + keys.length) % keys.length];
  if (key !== undefined) select(page.context, key);
}

/** Enter: a row opens, a card that does not run is resumed where it is. */
function activate(page: Page): void {
  const { item, sessionId, live } = page.front;
  if (item?.kind === 'older') expand(page.context, item.group);
  else if (item?.kind === 'folded') fold(page.context, item.group);
  else if (sessionId && !live) void resume(page.context, sessionId);
}

/** The group of what is in front, of a card too; none for a docked session. */
function frontGroup({ context, front }: Page): Shown | undefined {
  const { item } = front;
  return item?.kind === 'card' ? context.overview.groups.find((group) => group.items.includes(item)) : item?.group;
}

function foldFront(page: Page): void {
  const { view, model } = page.context.overview;
  const group = frontGroup(page);
  // With no headings there is nothing to fold.
  if (group && isGrouped(view, model.groups)) fold(page.context, group);
}

/** Out of the split, or, ended, off the page. */
function takeOff(page: Page): void {
  const { sessionId, live } = page.front;
  if (!sessionId) return;
  if (docked(page).includes(sessionId)) undock(page.context, sessionId);
  else if (!live && page.context.overview.page.places.held.has(sessionId)) dismiss(page.context, sessionId);
}

function openFront(page: Page): void {
  const session = page.context.overview.sessions.find((one) => one.sessionId === page.front.sessionId);
  if (session) open(page.context, session);
}

/** A card's menu; on "+ N older" or a folded group, the group's. */
function menuFront(page: Page): void {
  const { sessionId, item } = page.front;
  if (sessionId) page.menu(sessionId);
  else if (item?.kind === 'older' || item?.kind === 'folded') page.groupMenu(item.group)?.();
}

/** Escape ends Maximize, then the search; with neither it is the shell's. */
function escapeKeys({ context }: Page): KeyBinding[] {
  const { maximized, search: searching } = context.overview.state;
  if (maximized) return [{ key: 'escape', label: 'restore', run: () => maximize(context, maximized) }];
  return searching ? [{ key: 'escape', label: 'end search', run: () => endSearch(context) }] : [];
}

const SIDES: readonly [Side, string][] = [
  ['left', 'h'],
  ['right', 'l'],
  ['up', 'k'],
  ['down', 'j'],
];

export function pageKeys(page: Page): KeyBinding[] {
  const { context } = page;
  return [
    ...SIDES.flatMap(([side, letter]): KeyBinding[] => [
      { key: side, label: 'card', run: () => move(page, side) },
      { key: letter, run: () => move(page, side) },
    ]),
    { key: 'return', label: 'open', run: () => activate(page) },
    { key: '.', label: 'menu', run: () => menuFront(page) },
    { key: 'n', label: 'new', run: () => newSession(context) },
    { key: 'v', label: 'view', run: () => void filterAndView(context) },
    { key: 'f', label: 'search', run: page.search },
    { key: 's', label: 're-sort', run: () => resort(context.overview.page) },
    { key: 'c', label: 'collapse', run: () => foldFront(page) },
    { key: 'x', run: () => takeOff(page) },
    { key: 'pageup', label: 'page', run: () => turn(page, -1) },
    { key: 'pagedown', label: 'page', run: () => turn(page, 1) },
    ...escapeKeys(page),
  ];
}

const command = (id: string, label: string, run: () => void): Command => ({ id, label, group: 'Session Overview', run });

/** What is offered of the terminal of the card in front, each only where it does something. */
function terminalCommands(page: Page, sessionId: string): Command[] {
  const { context, front } = page;
  const beside = docked(page).includes(sessionId);
  const ended = !front.live && context.overview.page.places.held.has(sessionId);
  const splits = front.live || beside;
  return [
    ...(splits || ended ? [command('maximize-pane', 'Maximize the card, or back', () => maximize(context, sessionId))] : []),
    ...(splits ? [command('split-right', 'Split right', () => void splitCard(context, sessionId, 'right')), command('split-down', 'Split down', () => void splitCard(context, sessionId, 'down'))] : []),
    // The card's "Split" of the desktop: it goes beside the cards as it is.
    ...(front.live && !beside ? [command('add-to-split', 'Split: put the card beside the cards', () => dock(context, sessionId))] : []),
    ...(beside || ended ? [command('close-pane', 'Take the card off, or out of the split', () => takeOff(page))] : []),
  ];
}

/** What is offered of the session in front. */
function sessionCommands(page: Page): Command[] {
  const { context, front } = page;
  const { sessionId } = front;
  if (!sessionId) return [];
  // A docked session is no result of the search: it cannot be left out of it.
  const result = context.overview.state.search !== null && !docked(page).includes(sessionId);
  return [command('cards-open', 'Open the session in front', () => openFront(page)), ...terminalCommands(page, sessionId), ...(result ? [command('cards-leave-out', 'Leave out of this search', () => leaveOut(context, standsFor(context, sessionId)))] : [])];
}

function searchCommands({ context }: Page): Command[] {
  const { state, model } = context.overview;
  return [
    ...(state.search && model.running ? [command('cards-stop-found', `Stop ${model.running} running`, () => void stopResults(context))] : []),
    ...(state.leftOut.size ? [command('cards-restore', `Restore ${state.leftOut.size} left out`, () => restore(context))] : []),
    ...(state.search ? [command('cards-end-search', 'End the search of the cards', () => endSearch(context))] : []),
  ];
}

function filterCommand({ context }: Page): Command[] {
  const { view } = context.overview;
  const closed = view.includeClosed;
  return [command('cards-closed', closed ? 'Leave closed sessions out of the cards' : 'Include closed sessions in the cards', () => change(context, { ...context.overview.prefs, view: { ...context.overview.prefs.view, includeClosed: !closed } }))];
}

function groupCommands(page: Page): Command[] {
  const group = frontGroup(page);
  const run = group && page.groupMenu(group);
  return run ? [command('cards-group-menu', "Actions of the group's folder or project…", run)] : [];
}

export function pageCommands(page: Page): Command[] {
  const { context } = page;
  const toward = SIDES.map(([side]) => command(`focus-pane-${side}`, `Go to the card ${side}`, () => move(page, side)));
  return [
    ...toward,
    command('next-session', 'Next session', () => cycle(page, 1)),
    command('previous-session', 'Previous session', () => cycle(page, -1)),
    command('cards-previous-page', 'Previous page of the cards', () => turn(page, -1)),
    command('cards-next-page', 'Next page of the cards', () => turn(page, 1)),
    command('cards-new', 'New session from the cards…', () => newSession(context)),
    command('cards-view', 'Filter & view of the cards…', () => void filterAndView(context)),
    command('cards-search', 'Search the cards…', page.search),
    command('cards-resort', 'Re-sort the cards', () => resort(context.overview.page)),
    command('cards-fold', 'Collapse or expand the group', () => foldFront(page)),
    ...groupCommands(page),
    ...filterCommand(page),
    ...searchCommands(page),
    ...sessionCommands(page),
  ];
}
