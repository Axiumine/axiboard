// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The page global of views/project-env/env-island.tsx: renderEnvTab(project, body), which the project page calls when
// the tab shows, for the tests that drive a page by it (testing/page-names/README.md).
import { renderEnvTab } from '../../../../src/renderer/views/project-env/env-island';
import { pageWindow } from '../../publish';

export function installEnvTab(target: Record<string, unknown> = pageWindow()): void {
  target.renderEnvTab = renderEnvTab;
}
