// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The agent a scheduled task runs as: what the list says of it, and its field in the editor.
import { SCHEDULE_AGENT_HELP, SCHEDULE_AGENT_NOTES } from '@axiboard/shared/agents-actions-text';
import type { Schedule } from '@axiboard/shared/remote/dto';
import type { Choice } from '../../ui/contract';
import type { Field, FormValues } from '../../ui/kit';
import type { EditorData } from './editor-data';

/** "agent Night triage"; null for a task with no agent. */
export function agentText({ agentProfileId, agentName, agentNote }: Schedule): string | null {
  if (!agentProfileId) return null;
  if (!agentName) return 'its agent was removed';
  return agentNote ? `agent ${agentName} (see its note)` : `agent ${agentName}`;
}

const picked = (values: FormValues, existing: Schedule | undefined): string => (typeof values['agent'] === 'string' ? values['agent'] : (existing?.agentProfileId ?? ''));

/** The editor shows the field when there is an agent to pick, or the task has one. */
const shown = ({ agents = [], existing }: EditorData): boolean => agents.length > 0 || !!existing?.agentProfileId;

/** What the task is saved with: '' for no agent is null; undefined where there is no field, and the agent is left. */
export const agentToSave = (data: EditorData, values: FormValues): string | null | undefined => (shown(data) ? picked(values, data.existing) || null : undefined);

/** The CLI of the agent picked, which a task with no CLI of its own runs on. */
export const agentCli = ({ agents = [], existing }: EditorData, values: FormValues): string | null => agents.find((agent) => agent.id === picked(values, existing))?.cli ?? null;

/** The task's own agent when it is no longer among those to pick. */
function goneChoice(agents: readonly { id: string }[], value: string, existing: Schedule | undefined): Choice[] {
  if (!value || agents.some((agent) => agent.id === value)) return [];
  return [{ id: value, title: existing?.agentName ?? 'Deleted agent' }];
}

/** The computer's note on the saved agent, while it is still the one picked. */
function helpOf(value: string, existing: Schedule | undefined): string {
  const note = existing && value === existing.agentProfileId ? SCHEDULE_AGENT_NOTES[existing.agentNote ?? ''] : undefined;
  return note ?? SCHEDULE_AGENT_HELP;
}

export function agentField(data: EditorData, values: FormValues): Field[] {
  if (!shown(data)) return [];
  const { agents = [], existing } = data;
  const value = picked(values, existing);
  const choices = [{ id: '', title: 'No agent' }, ...goneChoice(agents, value, existing), ...agents.map((agent) => ({ id: agent.id, title: agent.name }))];
  return [{ kind: 'choice', id: 'agent', label: 'Agent', value, choices, help: helpOf(value, existing) }];
}
