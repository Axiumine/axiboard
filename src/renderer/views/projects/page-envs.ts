// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The page's environments of the Projects view: what the helpers (env.ts), the project flows
// (project-flows/flows-env.ts) and the sidebar's list (list-page-env.ts) read from the rest of the page,
// each from the module that defines it. One module gives all three, so the islands that install the
// helpers and the flows (and everything that imports them) do not import the page's modules.
// installProjectList() calls it (list-island.ts).
import { setPageFlowsEnv } from '../project-flows/island';
import { pageFlowsEnv } from '../project-flows/flows-env';
import { pageHelpersEnv } from './env';
import { setPageHelpersEnv } from './helpers-island';
import { setPageListEnv } from './list-env';
import { pageListEnv } from './list-page-env';

export function installPageEnvs(): void {
  setPageHelpersEnv(pageHelpersEnv);
  setPageFlowsEnv(pageFlowsEnv);
  setPageListEnv(pageListEnv);
}
