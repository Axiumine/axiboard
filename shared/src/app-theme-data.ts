// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// app-theme-data.js — the colour themes of the app, for app-themes.js: each
// theme's VS Code colours, its syntax colours and its 16 ANSI terminal colours
// (black, red, green, yellow, blue, magenta, cyan, white, then the bright ones).
// Sources and licences: shared/THEME-LICENSES.md; the notices travel
// with the apps in LICENSE_NOTICES. Data only. Shared with the phone app
// (@axiboard/shared): no DOM, no Node.
import { BUILTIN_THEMES } from './app-theme-data-builtin';
import { BUILTIN_COLOR_THEMES } from './app-theme-data-builtin-colors';
import { COMMUNITY_THEMES } from './app-theme-data-community';
import { CATPPUCCIN_THEMES } from './app-theme-data-community-catppuccin';
import { MORE_COMMUNITY_THEMES } from './app-theme-data-community-more';
import { AYU_THEMES } from './app-theme-data-community-ayu';
import { LICENSE_NOTICES } from './app-theme-licenses';
import type { ThemeData } from './app-theme-data-types';

const THEMES: ThemeData[] = [...BUILTIN_THEMES, ...BUILTIN_COLOR_THEMES, ...COMMUNITY_THEMES, ...CATPPUCCIN_THEMES, ...MORE_COMMUNITY_THEMES, ...AYU_THEMES];

export type { ThemeData } from './app-theme-data-types';

export { THEMES, LICENSE_NOTICES };
