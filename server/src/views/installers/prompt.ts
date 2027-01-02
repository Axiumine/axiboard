// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The install prompt, the same for every entry: written the user's own way, with what its placeholders stand for, or
// put back to the app's (Settings › Installers on the desktop).
import type { DeviceInstallers } from '@axiboard/shared/remote/dto-installers';
import { DEFAULT_TEMPLATE, MAX_TEMPLATE, PLACEHOLDERS } from '../../../../src/common/installers/prompt';
import type { Link } from '../../link/link';
import type { Choice, Dialogs } from '../../ui/contract';
import { saveInstallerSettings } from './data';

interface Asking {
  readonly link: Link;
  readonly dialogs: Dialogs;
}

/** What each placeholder stands for, and what a run in the background adds: the words of the desktop's dialog. */
const HOW = [...PLACEHOLDERS.map(({ name, description }) => `${name} ${description}`), 'A run in the background adds, out of sight, that nobody can answer and how to say how it went.'].join('\n');

/** Why a prompt cannot be saved, in the words of the desktop's dialog and of the computer; null when it can. */
export function promptTrouble(typed: string): string | null {
  if (!typed.trim()) return 'The install prompt is empty: Reset to default to start again.';
  if (!typed.includes('{{url}}')) return 'The install prompt needs {{url}}, the link of the tool.';
  return typed.length > MAX_TEMPLATE ? `Longer than ${MAX_TEMPLATE} characters.` : null;
}

/** Asks for the prompt until it can be saved or is left. */
async function write(asking: Asking, draft: string): Promise<void> {
  const typed = await asking.dialogs.prompt({ title: 'Install prompt', label: HOW, verb: 'save', initial: draft, multiline: true });
  if (typed === null) return;
  const trouble = promptTrouble(typed);
  if (trouble === null) {
    await saveInstallerSettings(asking.link, { template: typed === DEFAULT_TEMPLATE ? null : typed });
    return;
  }
  asking.dialogs.notice(trouble, 'error');
  await write(asking, typed);
}

async function reset({ link, dialogs }: Asking): Promise<void> {
  if (await dialogs.confirm({ title: 'Reset the install prompt to default?', text: 'Yours is lost.', yes: 'Reset to default', danger: true })) await saveInstallerSettings(link, { template: null });
}

export async function editPrompt(asking: Asking, { settings }: DeviceInstallers): Promise<void> {
  const own = settings.template ?? null;
  const restore: Choice[] = own === null ? [] : [{ id: 'reset', title: 'Reset to default' }];
  const choices = [{ id: 'edit', title: 'Edit…', detail: 'What the agent is asked, the same for every entry' }, ...restore];
  const picked = await asking.dialogs.pick({ title: 'Install prompt', choices });
  if (picked === 'reset') await reset(asking);
  else if (picked === 'edit') await write(asking, own ?? DEFAULT_TEMPLATE);
}
