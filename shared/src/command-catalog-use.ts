// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the phone app and the terminal interface do with a session's command catalog besides its rules
// (command-catalog-model.ts): whether there is one, the tab shown, the "Not used" filter, and Run.
//
// Shared with the phone app (@axiboard/shared): no DOM, no Node.

import { terminalSend } from './attachment-paste';
import { cliLabel } from './command-catalog-model';
import { isShell } from './other-cli';
import type { CatalogTab, CommandBadge, CommandCatalog, CommandDoc, SkillUse } from './command-catalog-model';

/** By entry id: the use of a skill or command of the user's. */
type CatalogUsage = Readonly<Record<string, { used?: SkillUse }>>;

/** Does a session have a catalog: its CLI has one, or a shell while any CLI has; a CLI the user added has none. */
function hasCommandCatalog(clis: readonly string[], session: { type?: string | null; runtime?: string | null; otherCli?: unknown } | null | undefined): boolean {
  if (!session || !clis.length) return false;
  if (session.type === 'terminal') return isShell(session);
  return clis.includes(session.runtime || 'claude');
}

/**
 * Run a picked command: its text, then Enter a moment later, as Send does
 * (terminalSend): written together, a TUI reads both as one paste.
 */
async function runCommand(write: (data: string) => unknown, text: string, wait: (ms: number) => Promise<unknown>): Promise<void> {
  const { writes, enterAfterMs } = terminalSend(text.trimEnd(), []);
  for (const data of writes) await write(data);
  await wait(enterAfterMs);
  await write('\r');
}

/** The tab shown: the one chosen while the catalog has it, else the first. */
function shownTab(tabs: readonly CatalogTab[], chosen: string | null): CatalogTab['id'] | null {
  return tabs.find((tab) => tab.id === chosen)?.id ?? tabs.at(0)?.id ?? null;
}

/** Whether the "Not used" filter is offered: the user's own tab, no search, and some use counted. */
function countsUse(tab: string | null, query: string, usage: CatalogUsage | null | undefined): boolean {
  return tab === 'custom' && !query && !!usage && Object.values(usage).some((own) => own.used);
}

const notUsed = (entries: readonly CommandDoc[], usage: CatalogUsage | null | undefined): CommandDoc[] => entries.filter((entry) => usage?.[entry.id]?.used?.count === 0);

/** The badges a row shows; the others show with the entry's details. */
const isRowBadge = ({ id }: CommandBadge): boolean => id === 'danger' || id === 'newer' || id === 'source' || id === 'bundled';

/** The version of the CLI the catalog is read for. */
const catalogVersion = (catalog: Pick<CommandCatalog, 'version'> | null | undefined): string | null => catalog?.version.session || catalog?.version.installed || null;

function formatDay(iso: string): string {
  const day = new Date(iso);
  return Number.isNaN(day.getTime()) ? '' : day.toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
}

/** The CLI and its version, and how old the docs are. */
function catalogFootnote(catalog: Pick<CommandCatalog, 'cli' | 'version' | 'docs'>): string {
  const cli = [cliLabel(catalog.cli), catalogVersion(catalog)].filter(Boolean).join(' ');
  const { docs } = catalog;
  const made = docs.generatedAt ? `docs of ${formatDay(docs.refreshedAt || docs.generatedAt)}` : '';
  return [cli, made].filter(Boolean).join(' · ');
}

export { hasCommandCatalog, runCommand, shownTab, countsUse, notUsed, isRowBadge, catalogVersion, catalogFootnote };
export type { CatalogUsage };
