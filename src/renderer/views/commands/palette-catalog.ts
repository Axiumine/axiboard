// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The catalog of the Commands palette (controller.ts): the api it comes from,
// what a palette opens with, and newer docs of the one shown.
import { withAgentEntries, type MentionAgent } from '../../../../shared/src/agent-mentions';
import type { CommandCatalog } from '../../../../shared/src/command-catalog-model';
import { activeElementInPage } from '../sidebar/owner-document';
import { readSkillUsage } from './skill-usage';
import type { SkillUsageMap } from '../../../common/ipc/commands-api';
import type { CommandPaletteController, Palette } from './controller';

interface CatalogApi {
  getCommandCatalogClis(): Promise<string[] | null>;
  getCommandCatalog(sessionId: string, options: { cli?: string; runtime: string }): Promise<CommandCatalog | null>;
  getSessionAgents(sessionId: string): Promise<MentionAgent[]>;
  openFileWindow(filePath: string): Promise<unknown>;
  sendInput(sessionId: string, text: string): void;
  writeClipboard(text: string): Promise<unknown>;
  openExternal(url: string): void;
  openCommandsWindow(info: { sessionId: string; runtime: string | null; type: string | null; title: string; cli: string | null; folder?: string }): void;
  onCommandCatalogUpdated?: (listener: (info: { cli?: string } | null) => void) => unknown;
}

export const catalogApi = (): CatalogApi => window.api;

/** The agents the session can be asked for with `@`; none when they cannot be read, and the palette opens without them. */
async function readAgents(sessionId: string): Promise<MentionAgent[]> {
  try {
    return await catalogApi().getSessionAgents(sessionId);
  } catch {
    return [];
  }
}

/** The session's catalog with its agents, or null when it cannot be read. */
async function readCatalog(sessionId: string, options: { cli?: string; runtime: string }): Promise<CommandCatalog | null> {
  try {
    const [catalog, agents] = await Promise.all([catalogApi().getCommandCatalog(sessionId, options), options.runtime === 'terminal' ? [] : readAgents(sessionId)]);
    return catalog && withAgentEntries(catalog, agents);
  } catch {
    return null;
  }
}

/** What a palette opens with: the session's catalog (null when it cannot be read) and the use of its skills, read together. */
export async function readPalette(sessionId: string, cli: string | undefined, runtime: string): Promise<[CommandCatalog | null, SkillUsageMap | null]> {
  const usage = readSkillUsage(sessionId, runtime);
  const catalog = await readCatalog(sessionId, cli ? { cli, runtime } : { runtime });
  return [catalog, await usage];
}

/** The newer catalog in the open palette, its place kept. */
function keepPlace(controller: CommandPaletteController, p: Palette, catalog: CommandCatalog): void {
  if (controller.onInstallers()) {
    p.catalog = catalog;
    controller.redraw();
    return;
  }
  const selectedId = controller.entries()[p.selected]?.id;
  p.catalog = catalog;
  const at = controller.entries().findIndex((e) => e.id === selectedId);
  p.selected = at >= 0 ? at : 0;
  const search = controller.el?.querySelector('.cmdp-search');
  controller.render(!!search && activeElementInPage() === search);
}

/** Newer docs were read: an open palette of that CLI shows them, keeping its place. */
export async function showNewerCatalog(controller: CommandPaletteController, info: { cli?: string } | null): Promise<void> {
  const p = controller.palette;
  const shown = p?.catalog;
  if (!p || !shown || (info?.cli && info.cli !== shown.cli)) return;
  const options = shown.target === 'terminal' ? { cli: shown.cli, runtime: 'terminal' } : { runtime: shown.cli };
  const catalog = await readCatalog(p.sessionId, options);
  if (controller.palette === p && catalog) keepPlace(controller, p, catalog);
}
