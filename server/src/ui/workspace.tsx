// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The side bar, the main area, the status line and the palette, and which of them has the keyboard.
import { useTerminalDimensions } from '@opentui/react';
import { useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { useAgentCommands } from './agent-commands';
import type { AppHosts, AppProps } from './app-types';
import { UnsavedContext, useKeys } from './hooks';
import { useLiveSessions, type LiveSessions } from './live-sessions';
import { completeTarget } from './complete-target';
import { useEscapeBack } from './escape-back';
import { MainArea } from './main-area';
import { Palette } from './palette';
import { commandsOf, type Command } from './palette-model';
import { PREFIX_HINTS, usePrefix } from './prefix';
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
  const narrow = useTerminalDimensions().width < NARROW_COLUMNS;
  const sidebar = !shell.zoomed && (!narrow || shell.area === 'sidebar');
  const main = !narrow || shell.area === 'main' || shell.zoomed;
  const mounted = useMounted(main);
  const lineColor = shell.area === 'sidebar' ? theme.accent : theme.border;
  const divider = narrow ? {} : { border: ['right' as const], borderColor: lineColor };
  useKeys(shell.area === 'sidebar', [
    { key: 'tab', label: 'view', run: () => shell.setArea('main') },
    { key: 'q', label: 'quit', run: shell.actions.quit },
    { key: 'ctrl+c', run: shell.actions.quit },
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
          />
        </box>
      ) : null}
      {mounted ? <MainArea hidden={!main} tabs={places.tabs} place={places.place} target={places.target} view={places.view} focused={shell.area === 'main'} zoomed={shell.zoomed} onTab={places.go} onFocus={() => shell.setArea('main')} /> : null}
    </box>
  );
}

export function Workspace(props: WorkspaceProps): ReactNode {
  const { hosts, views, prefixKey, palette, setPalette, asked } = props;
  const theme = useTheme();
  const data = useLiveSessions();
  const places = usePlaces(hosts.navigation, views, (target) => completeTarget(target, data));
  const agentCommands = useAgentCommands(data.projects);
  const [recent, setRecent] = useState<readonly string[]>([]);
  const shell = useShellActions({ places, prefixKey, savePrefix: props.savePrefix, quit: props.quit, openPalette: () => setPalette(true), reload: data.reload });
  const waiting = usePrefix(prefixKey, !asked && !palette, shell.actions);
  useEscapeBack(shell.area === 'main' && !asked && !palette, () => {
    // Only what a view opened is undone: escape never takes the user off a place they went to themselves.
    if (hosts.navigation.places.get().top.fromView) places.back();
    else shell.setArea('sidebar');
  });
  useThemeSetting(props.onTheme);
  useSessionRename(hosts.navigation);
  useFollowPlace(places, shell);
  useStartOnView(data, shell);
  const update = useUpdate(useStore(hosts.update));
  const actions: readonly Command[] = update ? [{ id: 'shell:update', label: `Update to ${update.version}: the command`, group: 'Shell', run: update.show }, ...shell.commands] : shell.commands;
  const done = (command: Command | null): void => {
    setPalette(false);
    if (!command) return;
    setRecent((was) => usedNow(was, command.id));
    command.run();
  };
  return (
    <box width="100%" height="100%" flexDirection="column" backgroundColor={theme.background}>
      <Panes data={data} places={places} shell={shell} />
      <StatusLine keys={hosts.keys} prefixKey={prefixKey} after={waiting ? PREFIX_HINTS : null} area={shell.area === 'sidebar' ? 'side bar' : (places.view?.title ?? 'view')} update={update} />
      {palette ? <Palette commands={commandsOf({ views, target: places.target, data, open: places.open, actions: [...actions, ...agentCommands] })} recent={recent} onDone={done} /> : null}
    </box>
  );
}
