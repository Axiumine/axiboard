// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { TabRouter, withLayoutContext } from 'expo-router';
import { CommonActions, createNavigatorFactory, getHeaderTitle, Header, TabActions, useNavigationBuilder, type DefaultNavigatorOptions, type ParamListBase, type TabNavigationState, type TabRouterOptions } from 'expo-router/react-navigation';
import { useEffect, useRef, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { useHinge } from '@/layout/hinge';
import { TabShown } from '@/layout/shown';
import { isColumn, useSidebar } from '@/layout/sidebar';
import { useAreaWidth } from '@/layout/size';
import { onTouch } from '@/shell/touch';
import { loadPrefs, savePrefs } from '@/store/prefs';
import { colors } from '@/theme';
import { leaveScreens } from './leave-screens';
import { isSideTab } from './look';
import { useSidebarLink } from '@/windows/sidebar-window';
import { SideColumn } from './SideColumn';
import { SidebarRail } from './SidebarRail';
import { SideStrip } from './SideStrip';

// The tabs on a computer, as Axiboard lays them out there: the strip on top of
// the sidebar changes its list (Projects, Files), and Terminals, Stats,
// the Task Manager and Settings take the workspace, beside whichever list is
// open. What is picked in a list opens over the workspace (AppStack). In a
// window too narrow for two panes, one tab at a time under the strip.
//
// As DuoTabs, which a phone, a tablet and DeX have: Expo Router's state holds
// only the tabs opened so far, so the ones about to show are loaded first, and
// each hears through TabShown whether it is on screen.

type Options = { headerShown?: boolean; headerTitle?: unknown; headerRight?: unknown; headerStyle?: object; headerTintColor?: string; headerTitleStyle?: object; headerRightContainerStyle?: object; sceneStyle?: object };
type Props = DefaultNavigatorOptions<ParamListBase, string | undefined, TabNavigationState<ParamListBase>, Options, Record<string, never>, any> & TabRouterOptions;

function SideTabsNavigator({ id, initialRouteName, children, screenOptions, backBehavior }: Props) {
  const { state, navigation, descriptors, NavigationContent } = useNavigationBuilder(TabRouter, { id, initialRouteName, children, screenOptions, backBehavior });
  const hinge = useHinge();
  const width = useAreaWidth();
  const isDetached = useSidebar((s) => s.isDetached);
  const isCompact = useSidebar(isColumn);
  useSidebarLink();
  const focused = state.routes[state.index].name;
  const focus = (name: string) => {
    if (focused !== name) navigation.dispatch(TabActions.jumpTo(name));
  };

  // The list in the sidebar, and what the workspace shows with no screen over it.
  const [side, setSide] = useState(() => (isSideTab(focused) ? focused : 'projects'));
  const [main, setMain] = useState<string | null>(null);
  // The app starts on `/`, which is the Terminals: on a computer it opens on the list used last, with nothing beside it.
  const [opening, setOpening] = useState(focused === 'index');
  if (opening && focused !== 'index') setOpening(false);
  if (isSideTab(focused) && side !== focused) setSide(focused);
  if (!opening && !isSideTab(focused) && main !== focused) setMain(focused);

  const started = useRef(false);
  useEffect(() => {
    if (started.current) {
      savePrefs({ sideTab: side });
      return;
    }
    started.current = true;
    if (focused !== 'index') return;
    // Lists that were saved and are no more: the sessions are in Projects, the plans in Files.
    const saved = loadPrefs().sideTab;
    const last = saved === 'plans' ? 'opened' : saved;
    navigation.dispatch(TabActions.jumpTo(typeof last === 'string' && isSideTab(last) ? last : 'projects'));
  }, [side, focused, navigation]);

  const wide = !!hinge;
  const free = !!hinge && width > hinge.x + hinge.width;
  const shown = !wide ? [focused] : free && main ? [side, main] : [side];
  const missing = shown.filter((name) => !state.routes.some((route) => route.name === name));
  useEffect(() => {
    for (const name of missing) navigation.dispatch(CommonActions.preload(name));
  }, [missing.join(), navigation]); // eslint-disable-line react-hooks/exhaustive-deps

  const pick = async (name: string) => {
    // A tab of the workspace takes the place of what is open over it.
    if (!isSideTab(name) && !(await leaveScreens())) return;
    navigation.dispatch(TabActions.jumpTo(name));
  };

  const scene = (key: string) => {
    const { options, route, render } = descriptors[key];
    const o = options as Options;
    return (
      <View style={styles.fill}>
        {/* A list has its name in the strip, and its main action under it. */}
        {isSideTab(route.name) || o.headerShown === false ? null : (
          <Header title={getHeaderTitle(options as any, route.name)} headerTitle={o.headerTitle as any} headerRight={o.headerRight as any} headerStyle={o.headerStyle} headerTintColor={o.headerTintColor} headerTitleStyle={o.headerTitleStyle} headerRightContainerStyle={o.headerRightContainerStyle} />
        )}
        <View style={[styles.fill, o.sceneStyle]}>{render()}</View>
      </View>
    );
  };

  const onTab = (name: string) => {
    void pick(name);
  };
  const strip = <SideStrip side={wide ? side : focused} main={free ? main : null} onTab={onTab} />;
  const aside = isDetached ? <SidebarRail /> : isCompact ? <SideColumn side={side} main={free ? main : null} onTab={onTab} /> : null;
  return (
    <NavigationContent>
      <View style={styles.fill}>
        {wide ? null : strip}
        <View style={styles.row}>
          {/* One tree for every width, so a window made wider or narrower does not build the tabs again. */}
          {state.routeNames.map((name) => {
            const route = state.routes.find((r) => r.name === name);
            const visible = shown.includes(name);
            const left = wide && name === side;
            return (
              <View key={name} style={!visible ? styles.hidden : left ? { width: hinge!.x } : wide ? [styles.workspace, { left: hinge!.x + hinge!.width }] : styles.fill} {...(wide ? onTouch(() => focus(name)) : {})}>
                {left && aside ? (
                  aside
                ) : (
                  <>
                    {left ? strip : null}
                    <TabShown.Provider value={visible}>{route && !(wide && isCompact && isSideTab(name)) ? scene(route.key) : null}</TabShown.Provider>
                  </>
                )}
              </View>
            );
          })}
          {free && !main ? (
            <View style={[styles.workspace, styles.nothing, { left: hinge.x + hinge.width }]}>
              <Text style={styles.hint}>Select a session from the sidebar to begin.</Text>
            </View>
          ) : null}
        </View>
      </View>
    </NavigationContent>
  );
}

/** Tabs for a computer. */
export const SideTabs = withLayoutContext(createNavigatorFactory(SideTabsNavigator)().Navigator);

const styles = StyleSheet.create({
  fill: { flex: 1 },
  row: { flex: 1, flexDirection: 'row' },
  hidden: { display: 'none' },
  workspace: { position: 'absolute', top: 0, right: 0, bottom: 0 },
  nothing: { alignItems: 'center', justifyContent: 'center', backgroundColor: colors.background },
  hint: { color: colors.textFaint, fontSize: 16 },
});
