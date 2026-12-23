// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The page a paired device draws the interfaces of show_ui in (renderer/genui/device-page.tsx): this computer's own
// build of the renderer, so that what an agent here writes is drawn by the components it was checked against.

import fs from 'fs';
import { appRoot, isBuilt, pathsFor } from './app-paths';
import { allow } from './remote-api';

function getGenUiPage(): { html: string } | { error: string } {
  try {
    return { html: fs.readFileSync(pathsFor(appRoot, isBuilt).page('genui-device.html'), 'utf8') };
  } catch {
    return { error: 'This Axiboard has no page for interfaces. Build or update it.' };
  }
}

allow('get-gen-ui-page', [], { run: getGenUiPage });
