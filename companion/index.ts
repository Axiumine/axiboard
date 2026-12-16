// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The app's entry: Expo Router's root ("main"), and the root of a tab opened
// in a window of its own ("window", modules/axiboard-window).
import '@/shell/entry';

import { AppRegistry } from 'react-native';

import { startNotifications } from '@/notifications/controller';
import { OWN_WINDOW } from '@/shell/own-window';
import { runOwnWindow } from '@/windows/run-own-window';
import { WindowRoot } from '@/windows/WindowRoot';

AppRegistry.registerComponent('window', () => WindowRoot);
// Apart from any screen: they keep coming while the app is in the background.
if (OWN_WINDOW === null) startNotifications();
else runOwnWindow(OWN_WINDOW);
