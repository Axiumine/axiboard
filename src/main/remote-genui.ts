// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The page a paired device draws the interfaces of show_ui in (renderer/genui/device-page.tsx): this computer's own
// build of the renderer, so that what an agent here writes is drawn by the components it was checked against. And an
// interface by the id of its link, axiboard-ui://<id>, for a tap on it in the device's terminal.

import fs from 'fs';
import { appRoot, isBuilt, pathsFor } from './app-paths';
import { get as savedGenUi } from './genui-store';
import { allow } from './remote-api';
import { isString } from './remote-checks';

function getGenUiPage(): { html: string } | { error: string } {
  try {
    return { html: fs.readFileSync(pathsFor(appRoot, isBuilt).page('genui-device.html'), 'utf8') };
  } catch {
    return { error: 'This Axiboard has no page for interfaces. Build or update it.' };
  }
}

/** What its session showed, or null when it is no longer kept. */
function getGenUi(_client: unknown, id: string): { title: string; source: string; sessionId: string } | null {
  const saved = savedGenUi(id);
  return saved && { title: saved.title, source: saved.source, sessionId: saved.sessionId };
}

allow('get-gen-ui', [isString(40)], { local: true, run: getGenUi });
allow('get-gen-ui-page', [], { run: getGenUiPage });
