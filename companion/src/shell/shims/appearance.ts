// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// @ts-expect-error: react-native-web ships no types.
import Base from 'react-native-web/dist/exports/Appearance';

// React Native's Appearance on a computer: react-native-web's, which cannot set
// the scheme. The page's own pieces (scroll bars, fields, menus) follow it.

const Appearance = {
  ...Base,
  setColorScheme(scheme: 'light' | 'dark' | 'unspecified' | null) {
    document.documentElement.style.colorScheme = scheme === 'light' || scheme === 'dark' ? scheme : '';
  },
};

export default Appearance;
