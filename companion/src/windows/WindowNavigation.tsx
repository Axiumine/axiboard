// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Expo Router's own focus context (useIsFocused asks it): not in its index, so
// from its build, which the package exports. Look here after an SDK upgrade.
import { FocusedRouteKeyContext, IsFocusedContext } from 'expo-router/build/react-navigation/core/useIsFocused';
import { ScreenRemovalPreventionSetterContext } from 'expo-router/build/global-state/removalPrevention';
import { NavigationContainerRefContext, NavigationContext, NavigationRouteContext } from 'expo-router/react-navigation';
import { LocalRouteParamsContext } from 'expo-router/build/Route';
import { useMemo, useState, type ReactNode } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { chrome, colors, spacing } from '@/theme';
import { InWindow } from '@/windows/in-window';
import { WindowPin } from '@/windows/WindowPin';

// A window of its own shows one screen and goes nowhere: it has no Expo
// Router of its own (the router is global, the main window's). The screens
// it shows still ask what navigation answers: whether they are in sight
// (always, here), and what their header holds (Stack.Screen's title and
// buttons). This answers that, and draws the header. Their useFocusEffect
// waits for a navigation container first: the stand-in is that one too, or
// the effect never runs. And what a screen holds while it has something
// unsaved (usePreventRemove) holds nothing here: the window asks as it closes.

type HeaderOptions = { title?: string; headerRight?: () => ReactNode };

const ROUTE = { key: 'window', name: 'window', params: {} };

const holdsNothing = () => {};

/** The navigation of a window: always in sight, alone, its options kept for the header. */
function windowNavigation(setOptions: (options: HeaderOptions) => void) {
  const none = () => {};
  return {
    isFocused: () => true,
    addListener: () => none,
    removeListener: none,
    setOptions: (options: HeaderOptions) => setOptions(options),
    setParams: none,
    getParent: () => undefined,
    getId: () => 'window',
    getState: () => ({ key: 'window', index: 0, routeNames: ['window'], routes: [ROUTE], type: 'stack', stale: false }),
    canGoBack: () => false,
    goBack: none,
    navigate: none,
    dispatch: none,
    reset: none,
    emit: () => ({ defaultPrevented: false }),
  };
}

/**
 * `children` under the header their screen asks for, `title` until it asks.
 * `tabs` sit in the header after the title, before the screen's buttons;
 * `action` is a button the window itself has, which its screen does not.
 * `bare`: no header here, the screen draws its own.
 * `params` are what a screen that opens with an address reads from it.
 */
export function WindowNavigation({ title, tabs, action, bare = false, params, children }: { title: string; tabs?: ReactNode; action?: ReactNode; bare?: boolean; params?: Record<string, string>; children: ReactNode }) {
  const insets = useSafeAreaInsets();
  const [options, setOptions] = useState<HeaderOptions>({});
  const navigation = useMemo(() => windowNavigation((next) => setOptions((now) => ({ ...now, ...next }))), []);
  return (
    // The stand-in has what the screens call; React Navigation's own type asks for much more.
    <NavigationContainerRefContext.Provider value={navigation as never}>
      <NavigationContext.Provider value={navigation as never}>
        <NavigationRouteContext.Provider value={ROUTE as never}>
          <IsFocusedContext.Provider value>
            <FocusedRouteKeyContext.Provider value={ROUTE.key}>
              <ScreenRemovalPreventionSetterContext.Provider value={holdsNothing}>
                {/* The header too: the buttons a screen puts there know where they are. */}
                <InWindow.Provider value>
                  <View style={styles.screen}>
                    {bare ? null : (
                      <View style={[styles.header, { paddingTop: insets.top }]}>
                        <Text style={[styles.title, !tabs && styles.titleFills]} numberOfLines={1}>
                          {options.title || title}
                        </Text>
                        {tabs}
                        <View style={styles.right}>
                          {action}
                          {options.headerRight?.()}
                          <WindowPin />
                        </View>
                      </View>
                    )}
                    <View style={styles.body}>
                      <LocalRouteParamsContext.Provider value={params}>{children}</LocalRouteParamsContext.Provider>
                    </View>
                  </View>
                </InWindow.Provider>
              </ScreenRemovalPreventionSetterContext.Provider>
            </FocusedRouteKeyContext.Provider>
          </IsFocusedContext.Provider>
        </NavigationRouteContext.Provider>
      </NavigationContext.Provider>
    </NavigationContainerRefContext.Provider>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.background },
  header: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, minHeight: 52, paddingHorizontal: spacing.lg, backgroundColor: chrome.header.background },
  title: { flexShrink: 1, color: chrome.header.text, fontSize: 17, fontWeight: '600' },
  titleFills: { flex: 1 },
  right: { flexDirection: 'row', alignItems: 'center' },
  body: { flex: 1 },
});
