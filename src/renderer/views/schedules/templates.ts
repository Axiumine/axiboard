// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What a new scheduled task can start from. The prompts are read by any of the CLIs in a session with no history,
// so each says all of it; "change nothing" is a request to the agent, not a lock.
import type { ScheduleCheckAnswer, ScheduleCondition } from '../../../common/ipc/p3-answers';
import { FIRST } from './ScheduleCondition';

/** What a template puts in the dialog; the values of the time fields are the fields' own text. */
export interface TemplateFill {
  name: string;
  prompt: string;
  every: string;
  time: string;
  minute: string;
  changed: boolean;
  condition: ScheduleCondition;
}

export interface Template extends TemplateFill {
  id: string;
}

/** What a new task's dialog opens with. */
export const BLANK: TemplateFill = { name: '', prompt: '', every: 'day', time: '09:00', minute: '0', changed: false, condition: FIRST };

const FORGE = `To know where the repository is hosted, run "git remote -v". For GitHub use the GitHub CLI (gh), for GitLab use the GitLab CLI (glab). If the one you need is missing or not signed in, say so in your reply, tell me how to connect it ("gh auth login" or "glab auth login"), and report only what you can see with git alone. If the project has more than one repository folder, look at each one.`;

const HANDS_OFF = `Only read. Do not create, edit or delete files, do not commit, fetch, pull or push, and do not comment on, approve, label, close, publish or merge anything, here or online. Do not send messages to anyone. Put everything you have to say in your reply in this session.`;

const prompt = (...parts: string[]): string => [...parts, FORGE, HANDS_OFF].join('\n\n');

const WAIT_FOR: ScheduleCondition = { commits: false, checks: false, pulls: false, command: null };

export const TEMPLATES: readonly Template[] = [
  {
    ...BLANK, id: 'triage', name: 'Morning triage', every: 'weekdays',
    prompt: prompt(
      'Tell me what needs my attention today in the project of this folder.',
      'Look at what changed since the previous working day (three days back on a Monday): the commits on every branch, the open pull requests or merge requests and what they wait for, the checks that fail, the new or active issues, and the open todos of the project, if you have a tool or a file that lists them.',
      'Answer with a short list, at most ten lines, in order of importance. For each line say what to look at, why today, and give the link or the file. Leave out what needs nothing from me. If nothing needs me, say so in one line. Say which of these you could not read.',
    ),
  },
  {
    ...BLANK, id: 'review', name: 'Review pull requests', every: 'hour', changed: true, condition: { ...WAIT_FOR, pulls: true },
    prompt: prompt(
      'Review the open pull requests (merge requests on GitLab) of the repository of this folder.',
      'Take those opened or updated in the last 2 hours; if there are none, those of the last 24 hours. If there are still none, say so and stop. Read the whole diff of each one ("gh pr diff" or "glab mr diff") and as much of the code around it as you need to judge it. Do not check out its branch, and do not run its code.',
      'Report real problems only: bugs, security holes, lost data, broken behaviour, missing error handling, and tests that do not test what they say. For each one give the file and the line, what goes wrong and when, and how you would fix it. Put the most serious first. When a pull request has no problem, say that you found none; do not invent one.',
    ),
  },
  {
    ...BLANK, id: 'checks', name: 'Look into failed checks', every: 'hour', changed: true, condition: { ...WAIT_FOR, checks: true },
    prompt: prompt(
      'Find out why checks are failing in the repository of this folder.',
      'Look at the latest checks of the default branch and of the open pull requests (merge requests on GitLab). If none fails, say so and stop. For each failure read the log of the failing job ("gh run view --log-failed" or "glab ci trace"), then the code and the recent commits it points to.',
      'For each failure say which check it is and where it ran, quote the few lines of the log that show the error, explain the cause, and propose the smallest change that would fix it, with the file and the line. Show that change in your reply; do not apply it and do not start the checks again. If you cannot tell the cause, or the log cannot be read, say so and what would be needed.',
    ),
  },
];

/** The template where no condition can be waited for: once a day, not every hour. */
export function withoutCondition(fill: TemplateFill): TemplateFill {
  return fill.changed ? { ...fill, every: BLANK.every, changed: false, condition: FIRST } : fill;
}

/** Whether a test check could read what a condition waits for; main says "could not check" when it cannot (schedules/watch.ts). */
export function canBeChecked({ error, lines = [] }: ScheduleCheckAnswer): boolean {
  return !error && !lines.some(line => /could not check/i.test(line));
}
