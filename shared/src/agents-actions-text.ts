// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The words of an agent's actions, of its schedule and of the check before a start, said the same by the desktop, the
// phone and Axiboard Remote.
//
// Shared with the phone app: no DOM, no Node.

import type { AgentActionDraft } from './agent-knowledge';

type ActionFields = Required<Omit<AgentActionDraft, 'id'>> & { id?: string };

const BLANK_ACTION: ActionFields = { name: '', prompt: '', opens: 'ask', shortcut: '' };

const PLACEHOLDER_MEANINGS: Readonly<Record<string, string>> = {
  '{{selection}}': 'the text selected when you run it',
  '{{project}}': 'the name of the project',
  '{{branch}}': 'the branch the folder is on',
};

const ACTIONS_INTRO = 'A prompt with a name and a place to run: from this page, a shortcut or the palette.';
const NO_ACTIONS = 'No action yet. New action makes something you ask often one click.';
const DISCARD_ACTION = 'Discard what you wrote of this action?';
const deleteActionQuestion = (name: string): string => `Delete the action "${name}"?`;
const selectTextFirst = (name: string): string => `Select some text first: “${name}” works on a selection.`;
const ADD_PROJECT_FOR_SESSION = 'Add a project first: a session starts in a project.';
const ADD_PROJECT_FOR_TASK = 'Add a project first: a task runs in a project.';

/** What an action says where the branch is not known: its sentence still reads. */
const branchWords = (branch: string): string => branch || 'the current branch';

const SCHEDULE_AGENT_NOTES: Readonly<Record<string, string>> = {
  session: 'A session wrote this prompt or chose the agent: it runs with the folder’s permissions, or with the agent’s where they are stricter.',
  wider: 'The agent may do more today than when you saved this task. It keeps what you approved until you save it again.',
};
const SCHEDULE_AGENT_HELP = 'Who runs it: its instructions, memory and model. Saving approves the permissions it has today.';

/** What the check before a start is told under. */
const START_STOPPED_TITLE = 'The agent cannot start';
const START_WARNED_TITLE = 'Before the agent starts';
const START_ANYWAY = 'Start anyway';

/** Where a problem of the check is set right: a page of the Settings, or a tab of the agent's page. One with no entry says it in its text. */
type StartFix = { settings: 'agents' | 'application' } | { tab: 'overview' | 'settings' };

const START_FIXES: Readonly<Record<string, StartFix>> = {
  'cli-off': { settings: 'agents' },
  'cli-missing': { settings: 'application' },
  'agent-archived': { tab: 'overview' },
  'agent-not-approved': { tab: 'overview' },
  'account-gone': { tab: 'settings' },
  'effort-invalid': { tab: 'settings' },
};

const startFixLabel = (fix: StartFix): string => {
  if ('tab' in fix) return 'Open the agent';
  return fix.settings === 'agents' ? 'Open CLIs' : 'Open Settings';
};

export type { ActionFields, StartFix };

export { BLANK_ACTION, PLACEHOLDER_MEANINGS, ACTIONS_INTRO, NO_ACTIONS, DISCARD_ACTION, deleteActionQuestion, selectTextFirst, ADD_PROJECT_FOR_SESSION, ADD_PROJECT_FOR_TASK, branchWords, SCHEDULE_AGENT_NOTES, SCHEDULE_AGENT_HELP, START_STOPPED_TITLE, START_WARNED_TITLE, START_ANYWAY, START_FIXES, startFixLabel };
