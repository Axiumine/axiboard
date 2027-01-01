// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What a new scheduled task can start from. The prompts are read by any of the CLIs in a session with no history,
// so each says all of it; "change nothing" is a request to the agent, not a lock.
import type { ScheduleCheckAnswer, ScheduleCondition } from './remote/dto';

/** What "Only when something changed" starts with. */
const FIRST: ScheduleCondition = { commits: true, checks: false, pulls: false, command: null };

/** What a template puts in the dialog; the values of the time fields are the fields' own text. */
interface TemplateFill {
  name: string;
  prompt: string;
  every: string;
  time: string;
  minute: string;
  changed: boolean;
  condition: ScheduleCondition;
}

interface Template extends TemplateFill {
  id: string;
}

/** What a new task's dialog opens with. */
const BLANK: TemplateFill = { name: '', prompt: '', every: 'day', time: '09:00', minute: '0', changed: false, condition: FIRST };

const FORGE = `To know where the repository is hosted, run "git remote -v". For GitHub use the GitHub CLI (gh), for GitLab use the GitLab CLI (glab). If the one you need is missing or not signed in, say so in your reply, tell me how to connect it ("gh auth login" or "glab auth login"), and report only what you can see with git alone. If the project has more than one repository folder, look at each one.`;

const HANDS_OFF = `Only read. Do not create, edit or delete files, do not commit, fetch, pull or push, and do not comment on, approve, label, close, publish or merge anything, here or online. Do not send messages to anyone. Put everything you have to say in your reply in this session.`;

const prompt = (...parts: string[]): string => [...parts, FORGE, HANDS_OFF].join('\n\n');

const WAIT_FOR: ScheduleCondition = { commits: false, checks: false, pulls: false, command: null };

/** A template that looks every hour, and runs only when there is news of what it waits for. */
const watched = ({ id, name, on }: { id: string; name: string; on: Partial<ScheduleCondition> }, ...parts: string[]): Template => ({ ...BLANK, id, name, every: 'hour', changed: true, condition: { ...WAIT_FOR, ...on }, prompt: prompt(...parts) });

const TEMPLATES: readonly Template[] = [
  {
    ...BLANK,
    id: 'triage',
    name: 'Morning triage',
    every: 'weekdays',
    prompt: prompt(
      'Tell me what needs my attention today in the project of this folder.',
      'Look at what changed since the previous working day (three days back on a Monday): the commits on every branch, the open pull requests or merge requests and what they wait for, the checks that fail, the new or active issues, and the open todos of the project, if you have a tool or a file that lists them.',
      'The copy on this computer may be behind the server, and you must not fetch: read the recent commits of the server\'s branches with gh or glab too (their "api" command can list branches and commits, only to read). If you cannot, say that you saw only the commits already on this computer and that there may be newer ones.',
      'Answer with a short list, at most ten lines, in order of importance. For each line say what to look at, why today, and give the link or the file. Leave out what needs nothing from me. If nothing needs me, say so in one line. Say which of these you could not read.',
    ),
  },
  watched(
    { id: 'review', name: 'Review pull requests', on: { pulls: true } },
    'Review the open pull requests (merge requests on GitLab) of the repository of this folder.',
    'Take the open ones opened or updated in the last 3 days, the most recently updated first, at most 10. Say which ones you reviewed, list the numbers of any others from those days that you left out, and say how many older open ones you did not look at. If there is none from those days, say that and stop.',
    'Read the whole diff of each one ("gh pr diff <number>" or "glab mr diff <number>") and as much of the code around it as you need to judge it. The files on this computer may be of another branch or out of date: read what you need of the pull request\'s own files from the server (with "gh api" or "glab api", only to read), and say if you could not. Do not check out its branch, and do not run its code.',
    'Report real problems only: bugs, security holes, lost data, broken behaviour, missing error handling, and tests that do not test what they say. For each one give the file and the line, what goes wrong and when, and how you would fix it. Put the most serious first. When a pull request has no problem, say that you found none; do not invent one.',
  ),
  watched(
    { id: 'checks', name: 'Look into failed checks', on: { checks: true } },
    'Find out why checks are failing in the repository of this folder.',
    'Look at the latest checks of the default branch and of the open pull requests (merge requests on GitLab). If none fails, say so and stop. Take at most 5 failures, the newest first, and name any others without looking into them.',
    'For each one read the log of the failing job, then the code and the recent commits it points to. On GitHub find the run with "gh run list" and read it with "gh run view <run-id> --log-failed". On GitLab find the pipeline with "glab ci list --status=failed", its failed jobs with "glab ci get --pipeline-id <pipeline-id> --status=failed --with-job-details", and read one with "glab ci trace <job-id>". Always give the id: without it these commands may wait for a choice.',
    'For each failure say which check it is and where it ran, quote the few lines of the log that show the error, explain the cause, and propose the smallest change that would fix it, with the file and the line. Show that change in your reply; do not apply it and do not start the checks again. If you cannot tell the cause, or the log cannot be read, say so and what would be needed.',
  ),
];

/** A template that waits for news, where no condition can be waited for: once a day, not every hour. */
function withoutCondition(fill: TemplateFill): TemplateFill {
  return { ...fill, every: BLANK.every, changed: false, condition: FIRST };
}

/** Whether a test check could read what a condition waits for; main says "could not check" when it cannot (schedules/watch.ts). */
function canBeChecked({ error, lines = [] }: ScheduleCheckAnswer): boolean {
  return !error && !lines.some((line) => /could not check/i.test(line));
}

/**
 * What is said beside the template chosen: what it asks of the agent, and why it adds no condition. `own`: the prompt is
 * no longer the template's; `off`: conditions are switched off; `plain`: it adds none.
 */
function templateNote({ off, checking, plain, own }: { off: boolean | null; checking: boolean; plain: boolean; own: boolean }): string {
  const asks = own ? 'The prompt is not the template’s as written: check what it asks the agent to do. The session settings below decide what it may do.' : 'It asks the agent to change nothing. This is an instruction, not a block: the session settings below decide what it may do.';
  if (checking) return `${asks} Checking what can be watched here…`;
  if (!plain) return asks;
  const why = off ? 'Conditions are off in Settings › Features' : 'GitHub or GitLab cannot be checked here';
  return `${asks} ${why}, so the template adds no condition.`;
}

export type { Template, TemplateFill };
export { BLANK, FIRST, TEMPLATES, withoutCondition, canBeChecked, templateNote };
