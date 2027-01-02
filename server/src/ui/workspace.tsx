// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The side bar, the main area, the status bar, the keys' line and the palette, and which of them has the keyboard.
import { useTerminalDimensions } from '@opentui/react';
import { createElement, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { useAgentCommands } from './agent-commands';
import type { AppHosts, AppProps } from './app-types';
import { useCommands, useOfferedCommands, useOpenMenu } from './command-registry';
import { prefixHints, SHORTCUTS } from './commands';
import type { FrontProps, ViewDefinition, ViewTarget } from './contract';
import { UnsavedContext, useKeys } from './hooks';
import { useLiveSessions, type LiveSessions } from './live-sessions';
import { completeTarget } from './complete-target';
import { useEscapeBack } from './escape-back';
import { commandOnKey, useDesktopShortcuts } from './desktop-keys';
import { useKeyList } from './key-list';
import { MainArea } from './main-area';
import { Palette } from './palette';
import { commandsOf, offeredRows, type Command } from './palette-model';
import { preference, usePreference } from './preferences';
import { PREFIX, runAfterPrefix, usePrefix, useRefusedPrefix, type AfterPrefix } from './prefix';
import { useSessionSteps } from './session-steps';
import { Sidebar } from './sidebar';
import { NARROW_COLUMNS, useSidebarSize, type SidebarSize } from './sidebar-size';
import { useSidebarView, type SideView } from './sidebar-view';
import { titleAt } from './tabs-model';
import { StatusBar } from './status-bar';
import { StatusLine } from './status-line';
import { useStore } from './store';
import { useTheme, type Theme } from './theme';
import { usePlaces, useSessionRename, type Places } from './use-places';
import { useShellActions, type ShellState } from './use-shell-actions';
import { useThemeSetting } from './use-theme-setting';
import { useUpdate } from './update';
import { unsavedOf } from './unsaved';
import { isList } from '@axiboard/shared/is-record';
import { useWaiting } from './waiting';
import { usedNow } from '@axiboard/shared/palette-match';

export interface WorkspaceProps extends AppProps {
  readonly hosts: AppHosts;
  readonly onTheme: (theme: Theme) => void;
  readonly palette: boolean;
  readonly setPalette: (open: boolean) => void;
  readonly asked: boolean;
}

/** A view that opens another, or the side bar that does, gives the main area the keyboard. */
function useFollowPlace(places: Places, shell: ShellState): void {
  const first = useRef(places.place);
  useEffect(() => {
    if (places.place !== first.current) shell.setArea('main');
    // Only a new place moves the keyboard: the shell is a new object at each render.
  }, [places.place]); // eslint-disable-line react-hooks/exhaustive-deps -- follows the place alone
}

/**
 * With no project yet there is nothing to choose on the side: the view, which says how to make one, starts with the
 * keyboard. Once, when the projects are first read.
 */
function useStartOnView({ loading, projects }: LiveSessions, shell: ShellState): void {
  const done = useRef(false);
  useEffect(() => {
    if (done.current || loading) return;
    done.current = true;
    if (!projects.length) shell.setArea('main');
    // Once, at the first answer: the shell is a new object at each draw.
  }, [loading]); // eslint-disable-line react-hooks/exhaustive-deps -- follows the first answer alone
}

interface Body {
  readonly data: LiveSessions;
  readonly places: Places;
  readonly shell: ShellState;
  readonly side: SideView;
  readonly size: SidebarSize;
  /** The side bar's cursor is on a row that names this. */
  readonly onAt: (target: ViewTarget) => void;
}

/** A view off the screen of a narrow terminal is taken down, unless it holds what is not saved: then only hidden. */
function useMounted(onScreen: boolean): boolean {
  const unsaved = useContext(UnsavedContext);
  return onScreen || unsavedOf(unsaved).length > 0;
}

/** The side bar and, beside the view, the line that the mouse drags to resize it. */
function SideColumn({ data, places, shell, side, size, onAt, narrow }: Body & { readonly narrow: boolean }): ReactNode {
  const theme = useTheme();
  const openMenu = useOpenMenu();
  const columns = useTerminalDimensions().width;
  const width = narrow ? columns : size.width - 1;
  const lineColor = shell.area === 'sidebar' ? theme.accent : theme.border;
  const waiting = useWaiting();
  const foot = useStore(waiting.foot);
  const notice = useStore(waiting.notice);
  return (
    <>
      <box width={width} flexShrink={0} flexDirection="column" onMouseDown={() => shell.setArea('sidebar')}>
        <Sidebar
          data={data}
          focused={shell.area === 'sidebar'}
          current={places.target}
          width="100%"
          columns={width}
          view={side.view}
          onFold={side.fold}
          onOlder={side.older}
          onOpen={(row) => {
            places.open(row.viewId, row.target);
            shell.setArea('main');
          }}
          onMenu={(row) => openMenu(row.target)}
          onAt={onAt}
        />
        {notice ?? foot}
      </box>
      {narrow ? null : <box width={1} flexShrink={0} border={['left']} borderColor={lineColor} onMouseDrag={(event) => size.resize(event.x + 1)} />}
    </>
  );
}

function Panes(body: Body): ReactNode {
  const { data, places, shell, size } = body;
  const narrow = useTerminalDimensions().width < NARROW_COLUMNS;
  // Hidden, as on a narrow screen, the side bar shows while it has the keyboard: no row of it is out of reach.
  const sidebar = !shell.zoomed && (shell.area === 'sidebar' || (!narrow && !size.hidden));
  const main = !narrow || shell.area === 'main' || shell.zoomed;
  const mounted = useMounted(main);
  useKeys(shell.area === 'sidebar', [
    { key: 'tab', label: 'view', run: () => shell.setArea('main') },
    { key: 'q', label: 'quit', run: shell.quit },
    { key: 'ctrl+c', run: shell.quit },
  ]);
  return (
    <box flexDirection="row" flexGrow={1} flexShrink={1} flexBasis={0} minHeight={1}>
      {sidebar ? <SideColumn {...body} narrow={narrow} /> : null}
      {mounted ? <MainArea hidden={!main} tabs={places.tabs} place={places.place} target={places.target} view={places.view} data={data} focused={shell.area === 'main'} zoomed={shell.zoomed} onTab={places.go} onFocus={() => shell.setArea('main')} /> : null}
    </box>
  );
}

/** What each area offers of what is in front (ViewDefinition.front): it draws nothing. */
function Fronts({ views, front }: Readonly<{ views: readonly ViewDefinition[]; front: FrontProps }>): ReactNode {
  return views.map(({ id, front: Front }) => (Front ? createElement(Front, { key: id, ...front }) : null));
}

/** Where the user is, for what is made new: the side bar's row while it has the keyboard, else the place on screen. */
function useWhere(area: ShellState['area'], data: LiveSessions, place: ViewTarget): { where: ViewTarget; onAt: (target: ViewTarget) => void } {
  const [row, setRow] = useState<ViewTarget>({});
  const named = row.projectId ?? row.sessionId ?? row.folder;
  return { where: area === 'sidebar' && named ? completeTarget(row, data) : place, onAt: setRow };
}

/** Offers the shell's own commands, and reads every command offered now with the keys the user gave them. */
function useCommandList(own: readonly Command[]) {
  useCommands(own);
  const commands = useOfferedCommands();
  const [shortcuts] = usePreference(SHORTCUTS);
  return { commands, shortcuts, ids: new Set(commands.map(({ id }) => id)) };
}

/** The name of the view on screen, for the status line. */
const areaOf = ({ view, target }: Places): string => (view ? titleAt(view, target) : 'view');

const isText = (value: unknown): value is string => typeof value === 'string';

/** The ids the palette ran, the last one first: kept, as on the desktop. */
const RECENT = preference<readonly string[]>('paletteRecent', [], (stored) => (isList(stored) ? stored.filter(isText) : undefined));

/** What the palette ran last comes first in it. */
function usePaletteChoice(setPalette: (open: boolean) => void): { recent: readonly string[]; done: (command: Command | null) => void } {
  const [recent, setRecent] = usePreference(RECENT);
  const done = (command: Command | null): void => {
    setPalette(false);
    if (!command) return;
    setRecent(usedNow(recent, command.id));
    command.run();
  };
  return { recent, done };
}

/** The keys of the shell while a view may have them: after the prefix, and the desktop's own, which need none. */
function useShellKeys(prefixKey: string, enabled: boolean, after: AfterPrefix): boolean {
  const desktop = useDesktopShortcuts();
  useRefusedPrefix();
  return usePrefix(prefixKey, enabled, {
    run: (key) => runAfterPrefix(key, prefixKey, after),
    alone: (key) => {
      const command = commandOnKey(key, desktop, after.commands);
      command?.run();
      return command !== undefined;
    },
  });
}

export function Workspace(props: WorkspaceProps): ReactNode {
  const { hosts, views, palette, setPalette, asked } = props;
  const theme = useTheme();
  const data = useLiveSessions();
  const places = usePlaces(hosts.navigation, views, (target) => completeTarget(target, data));
  const side = useSidebarView(data);
  const update = useUpdate();
  const reload = (): void => {
    side.resort();
    data.reload();
  };
  const listKeys = useKeyList(hosts.keys, !asked && !palette);
  const shell = useShellActions({ places, data, quit: props.quit, openPalette: () => setPalette(true), listKeys, reload, update });
  const { where, onAt } = useWhere(shell.area, data, places.target);
  const agentCommands = useAgentCommands(data.projects, where);
  const list = useCommandList(shell.commands);
  // After the shell's own: the palette lists them in this order.
  const size = useSidebarSize(shell);
  useSessionSteps(data, side.view, places);
  const { recent, done } = usePaletteChoice(setPalette);
  const [prefixKey] = usePreference(PREFIX);
  // An agent's action runs on the key the user gave it, though it is no command of the shell or of a view.
  const waiting = useShellKeys(prefixKey, !asked && !palette, { ...list, commands: [...list.commands, ...agentCommands], tabAt: places.tabAt });
  useEscapeBack(shell.area === 'main' && !asked && !palette, () => {
    // Only what a view opened is undone: escape never takes the user off a place they went to themselves.
    if (hosts.navigation.places.get().top.fromView) places.back();
    else shell.setArea('sidebar');
  });
  useThemeSetting(props.onTheme);
  useSessionRename(hosts);
  useFollowPlace(places, shell);
  useStartOnView(data, shell);
  return (
    <box width="100%" height="100%" flexDirection="column" backgroundColor={theme.background}>
      <Panes data={data} places={places} shell={shell} side={side} size={size} onAt={onAt} />
      <Fronts views={views} front={{ target: places.target, where, data, viewId: places.place.viewId }} />
      <StatusBar data={data} front={places.target.sessionId} hidden={shell.zoomed} onOpen={(viewId) => places.open(viewId, {})} />
      <StatusLine keys={hosts.keys} onMore={listKeys} prefixKey={prefixKey} after={waiting ? prefixHints(list.ids, list.shortcuts) : null} area={shell.area === 'sidebar' ? 'side bar' : areaOf(places)} update={update} />
      {palette ? <Palette commands={commandsOf({ views, target: places.target, where, data, open: places.open, actions: [...offeredRows(list.commands, list.shortcuts, prefixKey), ...offeredRows(agentCommands, list.shortcuts, prefixKey)] })} recent={recent} onDone={done} /> : null}
    </box>
  );
}
