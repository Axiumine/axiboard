// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The side bar, the main area, the status line and the palette, and which of them has the keyboard.
import { useTerminalDimensions } from '@opentui/react';
import { createElement, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { useAgentCommands } from './agent-commands';
import type { AppHosts, AppProps } from './app-types';
import { useCommands, useOfferedCommands, useOpenMenu } from './command-registry';
import { prefixHints, SHORTCUTS } from './commands';
import type { ViewDefinition, ViewTarget } from './contract';
import { UnsavedContext, useKeys } from './hooks';
import { useLiveSessions, type LiveSessions } from './live-sessions';
import { completeTarget } from './complete-target';
import { useEscapeBack } from './escape-back';
import { MainArea } from './main-area';
import { Palette } from './palette';
import { commandsOf, offeredRows, type Command } from './palette-model';
import { usePreference } from './preferences';
import { PREFIX, runAfterPrefix, usePrefix } from './prefix';
import { Sidebar } from './sidebar';
import { StatusLine } from './status-line';
import { useTheme, type Theme } from './theme';
import { usePlaces, useSessionRename, type Places } from './use-places';
import { useShellActions, type ShellState } from './use-shell-actions';
import { useThemeSetting } from './use-theme-setting';
import { useStore } from './store';
import { useUpdate } from './update';
import { unsavedOf } from './unsaved';
import { usedNow } from '@axiboard/shared/palette-match';

/** Under this many columns the side bar folds: it takes the whole width while it has the keyboard. */
export const NARROW_COLUMNS = 100;
export const SIDEBAR_COLUMNS = 32;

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
}

/** A view off the screen of a narrow terminal is taken down, unless it holds what is not saved: then only hidden. */
function useMounted(onScreen: boolean): boolean {
  const unsaved = useContext(UnsavedContext);
  return onScreen || unsavedOf(unsaved).length > 0;
}

function Panes({ data, places, shell }: Body): ReactNode {
  const theme = useTheme();
  const openMenu = useOpenMenu();
  const narrow = useTerminalDimensions().width < NARROW_COLUMNS;
  const sidebar = !shell.zoomed && (!narrow || shell.area === 'sidebar');
  const main = !narrow || shell.area === 'main' || shell.zoomed;
  const mounted = useMounted(main);
  const lineColor = shell.area === 'sidebar' ? theme.accent : theme.border;
  const divider = narrow ? {} : { border: ['right' as const], borderColor: lineColor };
  useKeys(shell.area === 'sidebar', [
    { key: 'tab', label: 'view', run: () => shell.setArea('main') },
    { key: 'q', label: 'quit', run: shell.quit },
    { key: 'ctrl+c', run: shell.quit },
  ]);
  return (
    <box flexDirection="row" flexGrow={1} flexShrink={1} flexBasis={0} minHeight={1}>
      {sidebar ? (
        <box width={narrow ? '100%' : SIDEBAR_COLUMNS} flexShrink={0} flexDirection="column" {...divider} onMouseDown={() => shell.setArea('sidebar')}>
          <Sidebar
            data={data}
            focused={shell.area === 'sidebar'}
            current={places.target}
            width="100%"
            onOpen={(row) => {
              places.open(row.viewId, row.target);
              shell.setArea('main');
            }}
            onMenu={(row) => openMenu(row.target)}
          />
        </box>
      ) : null}
      {mounted ? <MainArea hidden={!main} tabs={places.tabs} place={places.place} target={places.target} view={places.view} focused={shell.area === 'main'} zoomed={shell.zoomed} onTab={places.go} onFocus={() => shell.setArea('main')} /> : null}
    </box>
  );
}

/** What each area offers of what is in front (ViewDefinition.front): it draws nothing. */
function Fronts({ views, target, data }: Readonly<{ views: readonly ViewDefinition[]; target: ViewTarget; data: LiveSessions }>): ReactNode {
  return views.map(({ id, front: Front }) => (Front ? createElement(Front, { key: id, target, data }) : null));
}

/** Offers the shell's own commands, and reads every command offered now with the keys the user gave them. */
function useCommandList(own: readonly Command[]) {
  useCommands(own);
  const commands = useOfferedCommands();
  const [shortcuts] = usePreference(SHORTCUTS);
  return { commands, shortcuts, ids: new Set(commands.map(({ id }) => id)) };
}

export function Workspace(props: WorkspaceProps): ReactNode {
  const { hosts, views, palette, setPalette, asked } = props;
  const theme = useTheme();
  const data = useLiveSessions();
  const places = usePlaces(hosts.navigation, views, (target) => completeTarget(target, data));
  const agentCommands = useAgentCommands(data.projects);
  const [recent, setRecent] = useState<readonly string[]>([]);
  const update = useUpdate(useStore(hosts.update));
  const shell = useShellActions({ places, quit: props.quit, openPalette: () => setPalette(true), reload: data.reload, update });
  const list = useCommandList(shell.commands);
  const [prefixKey] = usePreference(PREFIX);
  const waiting = usePrefix(prefixKey, !asked && !palette, (key) => runAfterPrefix(key, prefixKey, { ...list, tabAt: places.tabAt }));
  useEscapeBack(shell.area === 'main' && !asked && !palette, () => {
    // Only what a view opened is undone: escape never takes the user off a place they went to themselves.
    if (hosts.navigation.places.get().top.fromView) places.back();
    else shell.setArea('sidebar');
  });
  useThemeSetting(props.onTheme);
  useSessionRename(hosts);
  useFollowPlace(places, shell);
  useStartOnView(data, shell);
  const done = (command: Command | null): void => {
    setPalette(false);
    if (!command) return;
    setRecent((was) => usedNow(was, command.id));
    command.run();
  };
  return (
    <box width="100%" height="100%" flexDirection="column" backgroundColor={theme.background}>
      <Panes data={data} places={places} shell={shell} />
      <Fronts views={views} target={places.target} data={data} />
      <StatusLine keys={hosts.keys} prefixKey={prefixKey} after={waiting ? prefixHints(list.ids, list.shortcuts) : null} area={shell.area === 'sidebar' ? 'side bar' : (places.view?.title ?? 'view')} update={update} />
      {palette ? <Palette commands={commandsOf({ views, target: places.target, data, open: places.open, actions: [...offeredRows(list.commands, list.shortcuts, prefixKey), ...agentCommands] })} recent={recent} onDone={done} /> : null}
    </box>
  );
}
