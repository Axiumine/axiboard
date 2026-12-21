// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The page globals the editor reads. The editor's own API (createCodeEditor,
// cmGetText ...), marked and DOMPurify are not among them any more: the page's
// islands entry puts the editor in the registry of app/page-vendors.ts, and
// every module that used them asks it (R23g).
import type * as AppThemesModule from '../../../shared/src/app-themes';
import type { AppThemeApi } from '../theme/types';

declare global {
  interface Window {
    /** The head's theme script (theme/app-theme.ts), when the page has it. */
    AppTheme?: AppThemeApi;
    AppThemes?: typeof AppThemesModule;
  }
}

export {};
