// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The command catalog as the terminal shows it: the entries shown, their rows, what one says and what can be done with it.
import { badgesOf, canRun, insertionFor, needsConfirm, searchCommands, stateNotice, tabsFor, usageText, type CatalogSessionState, type CatalogTab, type CommandCatalog, type CommandDoc } from '@axiboard/shared/command-catalog-model';
import { catalogVersion, countsUse, isRowBadge, notUsed, shownTab, type CatalogUsage } from '@axiboard/shared/command-catalog-use';
import type { ListRow } from '../../ui/list';

export interface CatalogLook {
  readonly query: string;
  readonly chosenTab: string | null;
  readonly unused: boolean;
}

export interface CatalogShown {
  readonly tabs: CatalogTab[];
  readonly tab: CatalogTab['id'] | null;
  /** Whether the "Not used" filter is offered. */
  readonly counted: boolean;
  readonly entries: CommandDoc[];
}

/** What the rows and the details of an entry depend on. */
export interface CatalogNow {
  readonly catalog: CommandCatalog;
  readonly state: CatalogSessionState;
  readonly usage: CatalogUsage | null;
  readonly now: number;
}

export interface CommandAction {
  readonly id: 'insert' | 'copy' | 'run';
  readonly label: string;
  /** What is typed or copied. */
  readonly text: string;
  /** Why it cannot be done now. */
  readonly disabled?: string;
}

export interface CommandQuestion {
  readonly title: string;
  readonly text: string;
  readonly yes: string;
  readonly danger?: boolean;
}

export const NO_ACTIONS = 'A key to press in the terminal.';

export const emptyCatalog = (catalog: CommandCatalog | null): string => (catalog ? 'Nothing matches.' : 'No commands for this session.');

export function catalogShown(catalog: CommandCatalog | null, { query, chosenTab, unused }: CatalogLook, usage: CatalogUsage | null): CatalogShown {
  const tabs = tabsFor(catalog);
  const tab = shownTab(tabs, chosenTab);
  const found = searchCommands(catalog?.entries ?? [], query, { tab: query.trim() ? null : tab, tabs: tabs.map(({ id }) => id) });
  const counted = countsUse(tab, query, usage);
  return { tabs, tab, counted, entries: counted && unused ? notUsed(found, usage) : found };
}

const usedText = (entry: CommandDoc, { usage, now }: CatalogNow): string => {
  const own = usage?.[entry.id];
  return own ? usageText(own.used, now) : '';
};

/** How an entry reads in the list: the command and its arguments, then its badges, its use and what it does. */
export function commandRow(entry: CommandDoc, context: CatalogNow): ListRow {
  const badges = badgesOf(entry, catalogVersion(context.catalog))
    .filter(isRowBadge)
    .map(({ label }) => label);
  const detail = [...badges, usedText(entry, context), entry.description].filter(Boolean).join(' · ');
  return { title: [entry.command, entry.inputArgs].filter(Boolean).join(' '), detail };
}

/** `name: a, b`, nothing with no values. */
const listed = (name: string, values: readonly string[] = []): string => (values.length ? `${name}: ${values.join(', ')}` : '');

/** What an entry open says, a line each. */
export function commandDetail(entry: CommandDoc, context: CatalogNow): string[] {
  const badges = badgesOf(entry, catalogVersion(context.catalog)).filter((badge) => !isRowBadge(badge));
  const prefix = entry.kind === 'slash' ? '/' : '';
  return [
    entry.description,
    badges.map(({ label }) => label).join(' · '),
    entry.outputBehavior,
    listed(
      'Also',
      entry.aliases?.map((alias) => prefix + alias),
    ),
    listed('Values', entry.acceptedValues),
    listed('Example', entry.example ? [entry.example] : []),
    entry.group,
    usedText(entry, context),
    stateNotice(entry, context.state),
  ].filter((line): line is string => !!line);
}

/** Insert or Copy, then Run for a command of an agent's prompt; none for a shortcut. */
export function commandActions(entry: CommandDoc, { catalog: { target }, state }: CatalogNow): CommandAction[] {
  const insertion = insertionFor(entry, { target });
  if (!insertion) return [];
  const { mode, text } = insertion;
  const first: CommandAction = { id: mode, label: mode === 'insert' ? 'Insert' : 'Copy', text };
  if (target !== 'agent' || mode !== 'insert') return [first];
  const { ok, reason = '' } = canRun(entry, { target, state });
  const run: CommandAction = { id: 'run', label: 'Run', text };
  return [first, ok ? run : { ...run, disabled: reason }];
}

/** What is asked before an action: a command that ends or replaces something, or text that would answer a question. */
export function commandQuestion(entry: CommandDoc, action: CommandAction['id'], state: CatalogSessionState): CommandQuestion | null {
  if (action === 'run') {
    const title = needsConfirm(entry);
    return title ? { title, text: '', yes: 'Run', danger: true } : null;
  }
  if (action !== 'insert' || state !== 'attention') return null;
  return { title: 'Insert anyway?', text: String(stateNotice(entry, state)), yes: 'Insert', danger: true };
}
