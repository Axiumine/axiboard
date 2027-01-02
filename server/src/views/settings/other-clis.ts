// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Settings › CLIs › Other CLIs, as the desktop's: each CLI the user added with its command, to change or remove, and one
// to add. They are rows of the tab; their form is a view of its own (cli-view.tsx).
import { START_ONLY_MEANS, type SavedCli } from '../../../../src/common/other-clis';
import { attempt } from '../../ui/attempt';
import { plainText } from '../../ui/plain-text';
import type { PressDeps, SettingRow } from './rows';

const CLI_VIEW = 'settings.cli';

async function remove({ link, dialogs }: PressDeps, { id, name }: SavedCli): Promise<void> {
  const yes = await dialogs.confirm({ title: `Remove ${plainText(name)}?`, text: 'Sessions already open go on.', yes: 'Remove', danger: true });
  if (yes) await attempt(dialogs, () => link.computer('remove-other-cli', id));
}

async function press(deps: PressDeps, cli: SavedCli): Promise<null> {
  const choices = [
    { id: 'edit', title: 'Edit' },
    { id: 'remove', title: 'Remove' },
  ];
  const picked = await deps.dialogs.pick({ title: plainText(cli.name), choices });
  if (picked === 'edit') deps.navigation.open(CLI_VIEW, { focusOn: { id: cli.id } });
  if (picked === 'remove') await remove(deps, cli);
  return null;
}

const row = (id: string, title: string, rest: Pick<SettingRow, 'value' | 'kind' | 'press' | 'opens'>): SettingRow => ({ id: `other-cli:${id}`, tab: 'agents', section: 'Other CLIs', title, help: START_ONLY_MEANS, ...rest });

/** None until the list is read. */
export function otherCliRows(clis: readonly SavedCli[] | undefined): SettingRow[] {
  if (!clis) return [];
  const saved = clis.map((cli) => row(cli.id, plainText(cli.name), { value: plainText(cli.command), kind: 'action', press: (deps) => press(deps, cli) }));
  return [...saved, row('add', 'Add a CLI…', { value: '', kind: 'open', opens: CLI_VIEW })];
}
