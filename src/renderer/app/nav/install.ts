// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The mouse's back button (nav-back.ts, from the legacy nav-history.js and nav-back.js). noteScreen is imported by its
// callers (absent in a project or session window); nav-history.ts is a pure model, imported by nav-back.ts. (The page
// globals the legacy scripts published, noteScreen and NavBack, which the tests still drive a page by, are
// testing/page-names/app/nav/install.ts.)
import { installNavBack } from './nav-back';

export function installNav(): void {
  installNavBack();
}
