// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Ready-made squads (design 12): a lead and the sessions it gives work to,
// each with the text its first prompt is. "New squad…" in a project's menu
// (squad-dialog.js) chooses one, and main.js starts its sessions
// (squad-launch.js). Pure: the page and main.js both load it.
// A classic script for the pages (the page's window gets the API) and a CommonJS
// module for main: these two names are whatever the host has, so only declared here.
declare const window: Record<string, unknown> | undefined;
declare const module: { exports: unknown } | undefined;

type SquadRole = 'lead' | 'dev' | 'reviewer';
/** What stands between braces in a role's prompt. */
type Placeholder = 'goal' | 'roster' | 'name';
interface SquadMember {
  name: string;
  role: SquadRole;
  cli: string;
}
interface SquadSession {
  name: string;
  role: SquadRole;
  runtime: string;
  initialPrompt: string;
}

// The design's texts. {goal}, {roster} and {name} are filled in once each.
const SQUAD_ROLES: Record<SquadRole, string> = {
  lead: [
    'You lead a squad of coding-agent sessions in Axiboard. Goal: {goal}',
    'Squad: {roster}.',
    'Split the goal into tasks and give each developer one task with send_message (subject "Task: ..."), naming the files it may edit. Answer every message in the same turn. Ask the reviewer to review each finished task (subject "Review: ..."). When the goal is met, send "owner" a message whose subject starts with "Done:".',
  ].join('\n'),
  dev: [
    'You are {name}, a developer in a squad of coding-agent sessions in Axiboard. Goal of the squad: {goal}',
    'Squad: {roster}. Your lead is "lead".',
    'Read the repository\'s instructions, then end your turn. When a message line arrives, run read_messages and do what it asks. Claim the files you edit with claim_files before editing them. When a task is done, send the lead a message whose subject starts with "Done:", saying what changed and how you checked it, then end your turn.',
  ].join('\n'),
  reviewer: [
    'You are {name}, the reviewer in a squad of coding-agent sessions in Axiboard. Goal of the squad: {goal}',
    'Squad: {roster}. Your lead is "lead".',
    'Read the repository\'s instructions, then end your turn. When a message line arrives, run read_messages. Review what each "Review:" message names, and answer its sender with send_message (subject starting with "Review:"): each finding with file and line, or "no findings". You do not edit files.',
  ].join('\n'),
};

(function (root: Record<string, unknown>) {
  const SQUAD_CLIS = ['claude', 'codex', 'opencode'];

  const member = (name: string, role: SquadRole, cli: string): SquadMember => ({ name, role, cli });
  // Each member's name in the squad, its role, and its CLI unless another is chosen. The lead is first.
  const SQUAD_PRESETS: Record<string, SquadMember[]> = {
    pair: [member('lead', 'lead', 'claude'), member('reviewer', 'reviewer', 'codex')],
    trio: [member('lead', 'lead', 'claude'), member('dev1', 'dev', 'codex'), member('reviewer', 'reviewer', 'claude')],
    star: [member('lead', 'lead', 'claude'), member('dev1', 'dev', 'claude'), member('dev2', 'dev', 'codex'), member('reviewer', 'reviewer', 'codex')],
  };
  /**
   * The sessions of a squad, the lead first: [{ name, role, runtime, initialPrompt }].
   * `clis` chooses a CLI by a member's name. Throws, with a sentence for the
   * user, for an unknown preset, a blank goal or a CLI that is not one of the three.
   */
  function squadLaunchPlan(presetId: string, goal: unknown, clis: Record<string, string | null | undefined> | null = {}): SquadSession[] {
    const preset = Object.hasOwn(SQUAD_PRESETS, presetId) ? SQUAD_PRESETS[presetId] : undefined;
    if (!preset) throw new Error(`There is no squad preset named "${presetId}".`);
    if (typeof goal !== 'string' || !goal.trim()) throw new Error('Write the goal of the squad.');
    const chosen = clis && typeof clis === 'object' ? clis : {};
    const members = preset.map(({ name, role, cli }) => {
      const runtime = Object.hasOwn(chosen, name) && chosen[name] != null ? (chosen[name] as string) : cli;
      if (!SQUAD_CLIS.includes(runtime)) throw new Error(`"${runtime}" is not a CLI a squad can use.`);
      return { name, role, runtime };
    });
    const roster = members.map(({ name, runtime }) => `${name} (${runtime})`).join(', ');
    // One pass, so that the goal is never read for placeholders.
    const fill = (text: string, values: Record<Placeholder, string>): string => text.replace(/\{(goal|roster|name)}/g, (_match, key: Placeholder) => values[key]);
    return members.map((one) => ({ ...one, initialPrompt: fill(SQUAD_ROLES[one.role], { goal: goal.trim(), roster, name: one.name }) }));
  }

  const api = { SQUAD_CLIS, SQUAD_ROLES, SQUAD_PRESETS, squadLaunchPlan };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else Object.assign(root, api);
})((typeof window !== 'undefined' ? window : globalThis) as Record<string, unknown>);
