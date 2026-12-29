// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The prompt improver's settings as rows, each with what editing it asks and saves.
import { CLIS, cliLabel, DEFAULT_TEMPLATE, MAX_TEMPLATE } from '@axiboard/shared/prompt-improver-model';
import type { PromptImproverSettings } from '@axiboard/shared/prompt-improver-model';
import { IMPROVER, templateOwner } from '@axiboard/shared/prompt-improver-rows';
import type { PromptImproverInfo } from '@axiboard/shared/remote/dto-review';
import type { Choice } from '../../ui/contract';
import type { SettingsChanges } from './data';

/** How a row is edited: a switch saves at once, a list is picked from, a number or a text is typed. */
export type Edit =
  | { kind: 'toggle'; changes: SettingsChanges }
  | { kind: 'pick'; choices: readonly Choice[]; current: string; changes: (picked: string) => SettingsChanges }
  | { kind: 'number'; current: number; changes: (typed: string) => SettingsChanges | null }
  | { kind: 'text'; current: string; changes: (typed: string) => SettingsChanges }
  | { kind: 'template'; current: string; changes: (typed: string) => SettingsChanges };

export interface ImproverRow extends Choice {
  readonly edit: Edit;
}

const ENGINES = [{ id: 'session', title: "The session's CLI" }, ...CLIS.map((cli) => ({ id: cli, title: cliLabel(cli) }))];
const MODES = [
  { id: 'recent', title: 'Prompt and last turns' },
  { id: 'none', title: 'Prompt only' },
];

const titleOf = (choices: readonly Choice[], id: string): string => choices.find((c) => c.id === id)?.title ?? id;
const onOff = (on: boolean): string => (on ? 'On' : 'Off');

/** A whole number typed, held in its range; nothing for anything else. */
function within(typed: string, range: { min: number; max: number }, key: 'recentTurns' | 'timeoutSec'): SettingsChanges | null {
  const value = Number(typed.trim());
  if (!typed.trim() || !Number.isInteger(value)) return null;
  return { [key]: Math.min(range.max, Math.max(range.min, value)) };
}

function toggle(key: 'enabled' | 'confirm', settings: PromptImproverSettings, detail?: string): ImproverRow {
  const on = settings[key];
  return { id: key, title: `${IMPROVER[key].label}: ${onOff(on)}`, ...(detail ? { detail } : {}), edit: { kind: 'toggle', changes: { [key]: !on } } };
}

function choiceRows(info: PromptImproverInfo): ImproverRow[] {
  const s = info.settings;
  const engines = ENGINES.filter((e) => e.id === 'session' || info.clis.includes(e.id) || e.id === s.engine);
  return [
    { id: 'engine', title: `${IMPROVER.engine.label}: ${titleOf(ENGINES, s.engine)}`, detail: IMPROVER.engine.help, edit: { kind: 'pick', choices: engines, current: s.engine, changes: (engine) => ({ engine }) } },
    { id: 'context', title: `${IMPROVER.context.label}: ${titleOf(MODES, s.context)}`, edit: { kind: 'pick', choices: MODES, current: s.context, changes: (context) => ({ context }) } },
  ];
}

function numberRows(s: PromptImproverSettings): ImproverRow[] {
  return [
    { id: 'turns', title: `${IMPROVER.turns.label}: ${s.recentTurns}`, detail: IMPROVER.turns.help, edit: { kind: 'number', current: s.recentTurns, changes: (typed) => within(typed, { min: 0, max: 20 }, 'recentTurns') } },
    { id: 'timeout', title: `${IMPROVER.timeout.label}: ${s.timeoutSec}`, detail: IMPROVER.timeout.help, edit: { kind: 'number', current: s.timeoutSec, changes: (typed) => within(typed, { min: 20, max: 600 }, 'timeoutSec') } },
  ];
}

function modelRows(s: PromptImproverSettings): ImproverRow[] {
  return CLIS.map((cli) => {
    const model = s.models[cli];
    const changes = (typed: string): SettingsChanges => ({ models: { ...s.models, [cli]: typed.trim() } });
    return { id: `model:${cli}`, title: `Model for ${cliLabel(cli)}: ${model || "CLI's default"}`, detail: IMPROVER.models.help, edit: { kind: 'text', current: model, changes } };
  });
}

/** The default prompt is stored as none, so a better default arrives by itself. */
function templateRows(info: PromptImproverInfo): ImproverRow[] {
  const custom = !!info.settings.template;
  const standard = info.defaultTemplate || DEFAULT_TEMPLATE;
  const changes = (typed: string): SettingsChanges => ({ template: typed === standard ? null : typed });
  const rows: ImproverRow[] = [{ id: 'template', title: `${IMPROVER.template.label}: ${templateOwner(custom)}`, detail: IMPROVER.template.help, edit: { kind: 'template', current: info.settings.template || standard, changes } }];
  if (custom) rows.push({ id: 'reset', title: IMPROVER.reset.label, edit: { kind: 'toggle', changes: { template: null } } });
  return rows;
}

export function improverRows(info: PromptImproverInfo): ImproverRow[] {
  const s = info.settings;
  return [toggle('enabled', s), toggle('confirm', s, IMPROVER.confirm.help), ...choiceRows(info), ...numberRows(s), ...modelRows(s), ...templateRows(info)];
}

/** Why an improver prompt cannot be saved; null when it can. */
export function templateTrouble(text: string): string | null {
  if (!text.trim()) return 'The improver prompt is empty. Reset it to the default to start again.';
  return text.length > MAX_TEMPLATE ? `Too long: at most ${MAX_TEMPLATE} characters.` : null;
}

/** The placeholders the prompt understands, one a line, and what the computer adds after it. */
export function templateHelp(info: PromptImproverInfo): string[] {
  const after = "After the prompt the computer adds, out of sight, the session's last turns and the commands, skills and MCP servers it has, with the instruction to use one when it clearly fits the task.";
  return [...info.placeholders.map((p) => `${p.name} ${p.description}`), after];
}
