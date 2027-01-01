// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The desktop's rows of the tools most used and of the commands that come back, which open the search on their actions:
// here each list is a choice.
import { shortTarget, times, toolLabel } from '@axiboard/shared/activity-text';
import type { ActivityCommand, ActivityTool } from '@axiboard/shared/activity-types';
import type { Dialogs } from '../../ui/contract';
import { plainText } from '../../ui/plain-text';

/** The tool picked, '' for any, null when none was. */
export function pickTool(dialogs: Dialogs, tools: readonly ActivityTool[], { initial, any }: { initial: string; any: boolean }): Promise<string | null> {
  const every = any ? [{ id: '', title: 'Any tool' }] : [];
  const choices = [...every, ...tools.map(({ tool, count }) => ({ id: tool, title: plainText(toolLabel(tool)), detail: times(count, 'action') }))];
  return dialogs.pick({ title: 'Show the actions of which tool?', choices, initial });
}

/** The command picked, as it is written; null when none was. */
export async function pickCommand(dialogs: Dialogs, commands: readonly ActivityCommand[]): Promise<string | null> {
  const choices = commands.map(({ target, count }, at) => ({ id: String(at), title: plainText(shortTarget(target)), detail: times(count, 'time') }));
  const picked = await dialogs.pick({ title: 'Show the actions of which command?', choices });
  return commands.find((_, at) => String(at) === picked)?.target ?? null;
}
