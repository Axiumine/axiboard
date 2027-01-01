// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A project's Overview: its widgets as panels in the columns that fit, in the order of its layout.
import { knownWidgets, byPlace, isWidgetId } from '@axiboard/shared/overview/layout';
import { sourcesOf } from '@axiboard/shared/overview/registry';
import type { WidgetId } from '@axiboard/shared/overview/catalog';
import type { Placed } from '@axiboard/shared/overview/types';
import type { OverviewLayoutDto } from '@axiboard/shared/remote/dto-overview';
import type { ScrollBoxRenderable } from '@opentui/core';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useAskedOnce } from '../../ui/asked';
import { accepted, attempt } from '../../ui/attempt';
import type { KeyBinding, ViewProps } from '../../ui/contract';
import { useKeys, useLoaded, useShell } from '../../ui/hooks';
import { Message, State } from '../../ui/state';
import { useWidth } from '../../ui/use-width';
import { pressButtons, runAction, type ActionContext, type Origin } from './actions';
import { addFile } from './add-file';
import { fitEntries, spotsOf, type Card, type Spot } from './board-layout';
import { byEntry, byPanel, placeOn, type Place } from './cursor';
import { EditScreen } from './edit-screen';
import type { Entry } from './entries';
import { LinkBox } from './link-box';
import { panelOf, type Panel } from './panel-model';
import { PanelBox } from './panel-box';
import { useSources } from './use-sources';
import { projectOf } from '../../ui/target';

const MINUTE = 60_000;

/** The time for the ages of the panels, a new one each minute. */
function useNow(): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), MINUTE);
    return () => clearInterval(timer);
  }, []);
  return now;
}

/** Says that the project is on screen: "Since you left" counts from the last time it was. */
function useSeen(projectId: string): void {
  const { link } = useShell();
  useEffect(() => {
    const see = (here: boolean): void => void link.request('see-project', projectId, here).catch(() => {});
    see(true);
    const timer = setInterval(() => see(true), MINUTE);
    return () => {
      clearInterval(timer);
      see(false);
    };
  }, [link, projectId]);
}

function usePanels(projectId: string, layout: OverviewLayoutDto) {
  const { link } = useShell();
  const now = useNow();
  const placed = knownWidgets(layout.layout.items)
    .toSorted(byPlace)
    .filter((item): item is Placed & { id: WidgetId } => isWidgetId(item.id));
  const names = [...new Set(placed.flatMap(({ id }) => sourcesOf(id)))];
  const { answers, store } = useSources(projectId, names);
  const cards: Card[] = placed.map((place) => ({ ...place, panel: panelOf(place.id, { sources: answers, now, has: (method) => link.has(method) }) }));
  return { cards, panels: cards.map((card) => card.panel), names, store };
}

interface Cursor {
  readonly place: Place | null;
  readonly to: (place: Place) => void;
  readonly panel: Panel | undefined;
  readonly entry: Entry | undefined;
}

function useCursor(panels: readonly Panel[]): Cursor {
  const [held, to] = useState<Place | null>(null);
  const place = placeOn(panels, held);
  const panel = panels.find((one) => one.id === place?.panel);
  return { place, to, panel, entry: panel?.entries.find((one) => one.key === place?.entry) };
}

const run = (work: () => Promise<unknown>) => (): void => void work();

/** Enter opens what the line is about, or what the panel's "Open" does; "o" is always the latter. */
function openKeys({ entry, panel }: Cursor, context: ActionContext, origin: Origin): KeyBinding[] {
  const open = entry?.open ?? panel?.opens;
  const opens = panel?.opens;
  return [...(open ? [{ key: 'return', label: 'open', run: run(() => runAction(context, open, origin)) }] : []), ...(opens ? [{ key: 'o', label: 'open tab', run: run(() => runAction(context, opens, origin)) }] : [])];
}

/** On "Added Files": a file of this computer, copied into the project. */
function addKeys({ panel }: Cursor, context: ActionContext): KeyBinding[] {
  const { shell, projectId } = context;
  if (panel?.id !== 'added') return [];
  const add = async (): Promise<void> => {
    if (await addFile(shell, projectId)) await context.readAgain(['added']);
  };
  return [{ key: 'a', label: 'add file', run: () => void attempt(shell.dialogs, add) }];
}

/** What can be done on the entry under the cursor. */
function entryKeys(cursor: Cursor, context: ActionContext, origin: Origin): KeyBinding[] {
  const check = cursor.entry?.check;
  const buttons = cursor.entry?.buttons;
  return [
    ...openKeys(cursor, context, origin),
    ...(check ? [{ key: 'space', label: 'tick', run: run(() => runAction(context, check, origin)) }] : []),
    ...(buttons?.length ? [{ key: 'b', label: buttons.map((button) => button.label.toLowerCase()).join(' / '), run: run(() => pressButtons(context, buttons, { ...origin, asks: cursor.entry?.detail })) }] : []),
  ];
}

function moveKeys(panels: readonly Panel[], { place, to }: Cursor): KeyBinding[] {
  if (!place) return [];
  const panel = (by: 1 | -1) => (): void => to(byPanel(panels, place, by));
  const entry = (by: 1 | -1) => (): void => to(byEntry(panels, place, by));
  return [
    { key: 'left', label: 'panel', run: panel(-1) },
    { key: 'right', label: 'panel', run: panel(1) },
    { key: 'up', label: 'line', run: entry(-1) },
    { key: 'down', label: 'line', run: entry(1) },
    { key: 'k', run: entry(-1) },
    { key: 'j', run: entry(1) },
    { key: 'h', run: panel(-1) },
    { key: 'l', run: panel(1) },
  ];
}

interface BoardProps {
  readonly projectId: string;
  readonly layout: OverviewLayoutDto;
  readonly focused: boolean;
  readonly onEdit: () => void;
}

interface PanelsProps {
  readonly spots: readonly Spot[];
  readonly cursor: Cursor;
  readonly focused: boolean;
}

/** Each panel at its place, with the lines that fit in it. */
function Panels({ spots, cursor, focused }: PanelsProps): ReactNode {
  const current = cursor.place?.panel;
  return (
    <box flexShrink={0} width="100%" height={Math.max(0, ...spots.map((spot) => spot.top + spot.height))}>
      {spots.map(({ panel, left, top, width, height }) => (
        <box key={panel.id} position="absolute" left={left} top={top} width={width} height={height} flexDirection="column" overflow="hidden">
          <PanelBox panel={{ ...panel, entries: fitEntries(panel.entries, panel.id === current ? cursor.place?.entry : null, height - 2) }} current={focused && panel.id === current} selected={cursor.place?.entry} onSelect={(entry) => cursor.to({ panel: panel.id, entry: entry.key })} />
        </box>
      ))}
    </box>
  );
}

function Board({ projectId, layout, focused, onEdit }: BoardProps): ReactNode {
  const shell = useShell();
  const { cards, panels, names, store } = usePanels(projectId, layout);
  const cursor = useCursor(panels);
  const { ref, width, measure } = useWidth();
  const scroll = useRef<ScrollBoxRenderable>(null);
  const [address, setAddress] = useState<string | null>(null);
  const current = cursor.place?.panel;
  useEffect(() => {
    if (current) scroll.current?.scrollChildIntoView(`panel:${current}`);
  }, [current, cursor.place?.entry]);
  const context: ActionContext = { shell, projectId, readAgain: (sources) => store.readAgain(sources), showLink: setAddress };
  const origin: Origin = { sources: current && isWidgetId(current) ? sourcesOf(current) : [] };
  useKeys(focused && address === null, [...moveKeys(panels, cursor), ...entryKeys(cursor, context, origin), ...addKeys(cursor, context), { key: 'r', label: 'refresh', run: () => void store.readAgain(names) }, ...(shell.link.has('save-overview-layout') ? [{ key: 'e', label: 'edit', run: onEdit }] : [])]);
  return (
    <box ref={ref} flexDirection="column" flexGrow={1} onSizeChange={measure}>
      {panels.length ? null : <Message text="This Overview has no widgets. Press e to choose what it shows." />}
      <scrollbox ref={scroll} flexGrow={1} flexShrink={1} flexBasis={0} minHeight={1}>
        {/* A column is left to the scroll bar. */}
        <Panels spots={spotsOf(cards, width - 1)} cursor={cursor} focused={focused} />
      </scrollbox>
      {address === null ? null : <LinkBox url={address} focused={focused} onClose={() => setAddress(null)} />}
    </box>
  );
}

export function OverviewView({ target, focused }: ViewProps): ReactNode {
  const projectId = projectOf(target);
  const { link } = useShell();
  const [editing, setEditing] = useState(false);
  useSeen(projectId);
  // The desktop's "Edit overview" command opens the tab already being edited.
  useAskedOnce(target.focusOn, 'edit', link.has('save-overview-layout'), () => setEditing(true));
  const layout = useLoaded(`overview-layout:${projectId}`, async (link) => accepted(await link.request('get-overview-layout', projectId)), ['overview-layout-changed']);
  const close = (): void => {
    setEditing(false);
    layout.reload();
  };
  return <State of={layout}>{(found) => (editing ? <EditScreen projectId={projectId} found={found} focused={focused} onClose={close} /> : <Board projectId={projectId} layout={found} focused={focused} onEdit={() => setEditing(true)} />)}</State>;
}
