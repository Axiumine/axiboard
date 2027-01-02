// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// How the task as the editor's form has it would start, for what the form says of its permissions
// (@axiboard/shared/start-permissions).
import type { Schedule } from '@axiboard/shared/remote/dto';
import { fieldsFor } from '@axiboard/shared/session-config';
import type { StartAsked } from '@axiboard/shared/start-permissions';
import type { FormValues } from '../../ui/kit';
import { agentToSave } from './agent';
import type { EditorData } from './editor-data';
import type { SessionContext } from './session-settings';

type Configs = NonNullable<Schedule['sessionConfig']>;

/**
 * Only what this CLI takes, as the computer resolves the options of a start (resolveOptions): the mode kept for Claude
 * Code says nothing of a Codex task.
 */
function takenBy(cli: string, options: Readonly<Record<string, unknown>>): Record<string, unknown> {
  const taken = new Set(fieldsFor(cli).map(({ key }) => key));
  return Object.fromEntries(Object.entries(options).filter(([key]) => taken.has(key)));
}

/** null until the settings of its folder are read. */
export function startAsked(data: EditorData, values: FormValues, session: SessionContext | undefined, configs: Configs): StartAsked | null {
  if (!session) return null;
  const { runtime, defaults } = session;
  const own = configs[runtime];
  const agentId = agentToSave(data, values);
  return { cli: runtime, agent: data.agents?.find(({ id }) => id === agentId), options: takenBy(runtime, { ...defaults, ...own }), own };
}
