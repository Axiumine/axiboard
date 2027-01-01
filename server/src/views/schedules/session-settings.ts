// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// "Session Settings" of a task: the folder's defaults, or the task's own, for the CLI and folder it would run with.
import type { ClaudeAccount, Schedule } from '@axiboard/shared/remote/dto';
import type { Link } from '../../link/link';
import { act } from '../../ui/act';
import type { Field, FormValues } from '../../ui/kit';
import { isRecord } from '../../ui/record';
import { optionFields, optionsOf } from '../sessions/options-form';

export interface SessionContext {
  readonly runtime: string;
  readonly projectPath: string;
  readonly defaults: Readonly<Record<string, unknown>>;
  readonly accounts: readonly ClaudeAccount[];
}

export async function readSession(link: Link, place: Record<string, string | null | undefined>): Promise<SessionContext> {
  const context: unknown = await link.request('get-schedule-context', place);
  const answer = isRecord(context) ? context : {};
  const projectPath = isRecord(answer.target) ? answer.target.projectPath : undefined;
  if (typeof projectPath !== 'string') throw new Error(typeof answer.error === 'string' ? answer.error : 'The folder of the task cannot be read.');
  const [defaults, accounts] = await Promise.all([
    act(link, 'get-effective-settings', projectPath),
    act(link, 'get-claude-accounts').then(
      (claude) => claude.accounts,
      () => [],
    ),
  ]);
  return { runtime: typeof answer.runtime === 'string' ? answer.runtime : 'claude', projectPath, defaults: isRecord(defaults) ? defaults : {}, accounts };
}

type Configs = NonNullable<Schedule['sessionConfig']>;

/** A field of one CLI's options: what was set for one CLI never goes to another. */
const idOf = (runtime: string, key: string): string => `option:${runtime}:${key}`;

/** A field with what was written in it: a form drawn anew must show what would be saved. */
function held(field: Field, value: string | boolean | undefined): Field {
  if (value === undefined) return field;
  return field.kind === 'switch' ? { ...field, value: value === true } : { ...field, value: String(value) };
}

/** The switch, and with it on the fields of the CLI. */
export function sessionFields(session: SessionContext | undefined, configs: Configs, values: FormValues): Field[] {
  if (!session) return [];
  const { runtime, projectPath, defaults, accounts } = session;
  const own = configs[runtime];
  const custom = values.custom ?? !!own;
  const toggle: Field = { kind: 'switch', id: 'custom', label: 'Customize session settings', value: custom === true, help: `Off: the defaults of ${projectPath}` };
  if (!custom) return [toggle];
  const options = optionFields(runtime, { ...defaults, ...own }, { accounts }).map((field) => {
    const id = idOf(runtime, field.id);
    return { ...held(field, values[id]), id };
  });
  return [toggle, ...options];
}

/** The task's session settings to save: only what differs from the folder's defaults. */
export function configsOf(session: SessionContext | undefined, configs: Configs, values: FormValues): Configs {
  if (!session) return configs;
  const { runtime, defaults, accounts } = session;
  const { [runtime]: own, ...others } = configs;
  if (!(values.custom ?? !!own)) return others;
  const base = optionFields(runtime, defaults, { accounts });
  const set = (key: string): string | boolean | undefined => values[idOf(runtime, key)];
  const changed = base.flatMap((field) => {
    const value = set(field.id);
    return value !== undefined && value !== field.value ? [[field.id, value] as const] : [];
  });
  const chosen = optionsOf(runtime, Object.fromEntries(changed), {}, { accounts });
  const shown = new Set(base.map((field) => field.id));
  const kept = Object.entries(own ?? {}).filter(([key]) => !shown.has(key) || set(key) === undefined);
  return { ...others, [runtime]: { ...Object.fromEntries(kept), ...chosen } };
}
