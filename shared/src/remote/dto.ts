// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The shapes of what the desktop answers a phone (remote-api.js and the
// remote-* modules): JSON, as call() sends it, so undefined comes as null and
// dates as strings. Kept by hand, from the phone app's models; the desktop's
// handlers are to be checked against them when they become TypeScript.

import type { OtherCli } from '../other-cli';
import type { SessionOrigin } from '../session-origin';

/** A session as get-projects returns it. */
export type Session = {
  sessionId: string;
  summary?: string | null;
  firstPrompt?: string | null;
  name?: string | null;
  aiTitle?: string | null;
  created?: string | null;
  modified?: string | null;
  messageCount?: number;
  projectPath: string;
  runtime?: string | null;
  type?: string;
  /** The conversation it is part of: closed ones of one slug stand as one in the Sessions list. */
  slug?: string | null;
  starred?: number;
  /** A pinned session's star color, an index into STAR_TINTS (star-tints.js); none from an older desktop. */
  starTint?: number | null;
  /** A pinned session's place among its project's pinned ones (pinned-order.js); null until a drag, none from an older desktop. */
  pinRank?: number | null;
  archived?: number;
  projectId?: string | null;
  trackId?: string | null;
  /** The scheduled task that started it; null or none for a session of no task, and none from an older desktop. */
  scheduleId?: string | null;
  /** The session that started it with Axiboard's tools (launches.ts); none from an older desktop. */
  launchedBy?: string | null;
  /** The name of the app outside Axiboard that started it; none for any other session, and from an older desktop. */
  launchedFrom?: string;
  /** Where the user started it from, when not from the computer's window; none for any other session, and from an older desktop. */
  origin?: SessionOrigin;
  /** Its name in the squad of the sessions started by sessions ('lead' for the first one). */
  squadName?: string | null;
  /** The agent it is a session of, with the name it has or had; none for any other session, and from an older desktop. */
  agentId?: string;
  agentName?: string;
  /** The CLI the user added that this terminal runs (other-cli.ts); none for any other session, and from an older desktop. */
  otherCli?: OtherCli;
};

/** A folder as get-projects returns it. */
export type Folder = { folder: string; projectPath: string; sessions: Session[] };

/**
 * The tokens in a session's context now, in get-session-states (`context`) and
 * the session-context event. `window` is its size, only when the transcript
 * says it (Codex), else null.
 */
/** A question of a session that waits for the user's yes or no (the desktop's common/ipc/confirmations-api.d.ts). */
export type Confirmation = {
  id: string;
  sessionId: string;
  from: string;
  tool: string;
  title: string;
  details: { label: string; value: string }[];
  askedAt: number;
  expiresAt: number;
  /** The id of the app outside Axiboard that asks, when it is no session (client-id.ts); none from an older desktop. */
  client?: string;
  /** The project that app asks about, when there is one; none from an older desktop. */
  projectId?: string;
  /** How it may be answered on the computer; a phone always answers with a press. None from an older desktop. */
  answers?: 'voice-or-click' | 'click';
  /** 'computer' never reaches a phone: the desktop keeps those questions to itself. */
  where?: 'computer';
};
export type ContextUsage = { tokens: number; window: number | null };

/**
 * A session at work that has gone quiet, in get-session-states (`quiet`) and the
 * session-quiet event of the windows: since when its turn runs, and since when
 * nothing was written, or since when `command` runs (its first words, masked).
 */
export type SessionQuiet = { workingSince: number; since: number; command?: string };

/**
 * What a session whose turn is over waits for, in get-session-states (`awaiting`) and the session-awaiting event: it goes
 * on by itself, and nothing is asked of the user. `until` is when the last of its waits ends at most. None from an older
 * desktop. A kind this app does not know is left out of the words. `answering`: the user wrote to it meanwhile, so the end
 * of that turn is told, though it goes on awaiting.
 */
export type AwaitedThing = { kind: 'session'; sessionId: string; title?: string; asks?: boolean } | { kind: 'time'; at: number } | { kind: 'ci'; checks: string } | { kind: 'file'; name: string };
export type SessionAwaiting = { since: number; until: number; for: AwaitedThing[]; answering?: boolean };

/** What the CLI of a session still runs in the background, with its turn over or not. The session may be finished all the same. */
export type SessionBackground = { count: number; since: number; titles?: string[] };

/**
 * A live PTY, from get-session-states and the events that follow.
 * `busySince` is when this phone saw it start working (ms); unknown when it
 * was already working when the phone connected. `subagents` is set while a
 * subagent works for the session, even if its main agent waits and is not
 * busy; an older desktop never says, which reads as false. `context` is absent
 * while unknown or switched off, and from an older desktop.
 */
export type LiveState = { busy: boolean; attention: boolean; exited: boolean; starting: boolean; busySince?: number; subagents?: boolean; context?: ContextUsage; quiet?: SessionQuiet; awaiting?: SessionAwaiting; background?: SessionBackground };

export type Track = { id: string; name: string; status: 'active' | 'done'; cwd: string | null; cli: string | null; sessions: Session[] };
export type ProjectFolder = { path: string; mode: 'in-place' | 'worktree'; sourcePath?: string | null; branch?: string | null };

export type Schedule = {
  id: string;
  name: string;
  prompt: string;
  projectId: string | null;
  trackId: string | null;
  cwd: string | null;
  every: '15m' | '30m' | 'hour' | 'day' | 'weekdays' | 'week' | 'once' | 'cron';
  atHour: number | null;
  atMinute: number | null;
  weekday: number | null;
  cron: string | null;
  /** `every = 'once'`: the instant of its one run, ISO text; none from an older desktop. */
  runAt?: string | null;
  cli: string | null;
  enabled: boolean;
  lastRunAt: string | null;
  sessionConfig?: Record<string, Record<string, unknown>>;
  catchUp?: boolean | number;
  /** What a repeating task waits for before it starts, the last check of it, and whether conditions are off. */
  condition?: ScheduleCondition | null;
  lastCheck?: { at: string; text: string } | null;
  conditionsOff?: boolean;
  /** The starts that did not happen, the latest first, `times` of them in a row with the same reason; left out where there are none. */
  skips?: { at: string; text: string; times: number; held?: boolean }[];
  /** The user let it start by itself in Bypass, for what it waits for now. */
  bypassAllowed?: boolean;
  /** The old schedule-*.md file it came from, which stays the source of truth. */
  sourceFile?: string | null;
  /** The agent it runs as: a device shows it and does not change it. `agentNote`: it runs with the folder's permissions, or the agent may now do more than was approved. */
  agentProfileId?: string;
  agentName?: string | null;
  agentNote?: 'session' | 'wider';
};

/** Any one of these being new starts a task; `command` is a command line run on the computer. */
export type ScheduleCondition = { commits: boolean; checks: boolean; pulls: boolean; command: string | null };

/** What test-schedule-check answers. */
export type ScheduleCheckAnswer = { error?: string; starts?: boolean; lines?: string[] };

/** A day of get-schedule-calendar, with the runs of the tasks on it (the computer's time). */
export type ScheduleCalendarDay = {
  key: string;
  start: number;
  day: number;
  inMonth: boolean;
  today: boolean;
  runs: { scheduleId: string; name: string; at: number; allDay: boolean; state: 'planned' | 'done' | 'missed'; text: string }[];
};

/** A node of get-project-tree. */
export type Project = {
  id: string;
  name: string;
  root: string;
  status: 'active' | 'done';
  snoozedUntil: string | null;
  defaultCwd: string | null;
  /** The Claude account chosen for its sessions (get-claude-accounts), null for none; a desktop before accounts has none. */
  claudeConfigDir?: string | null;
  /** Starred: listed above Active, and first on the Snoozed and Done shelves. */
  starred?: boolean;
  /** Its place in the Starred section (pinned-order.js); null until a drag, none from an older desktop. */
  starRank?: number | null;
  /** Its note (note.md) has something written in it. */
  hasNote?: boolean;
  /** The version of its picture (get-project-icon); null when it shows initials, none from an older desktop. */
  icon?: string | null;
  /** The project folder's name, and the worktree branch when none is set. */
  slug?: string;
  /** One branch for every worktree of the project (branchName, else the slug), or each worktree names its own. */
  sharedBranch?: boolean;
  branchName?: string | null;
  folders: ProjectFolder[];
  tracks: Track[];
  schedules: Schedule[];
  sessions: Session[];
  lastActivity?: string | null;
  modified?: string | null;
};

/** `id`: since 1.6, the entry in the database (apply-plan-ops); `line` is its line in the tracker or the todos as Markdown. */
/** `archivedAt`: when a todo, or a phase with its items, went into the archive (since 1.8); null while it is active. */
export type PlanItem = PlanMarks & { line: number; text: string; done: boolean; id?: string; createdAt?: string; archivedAt?: string | null };
export type Phase = PlanMarks & { title: string; line: number; headingDone: boolean | null; items: PlanItem[]; ticked: number; done: boolean; single?: boolean; id?: string; archivedAt?: string | null };
/**
 * When what is done was closed, and by whom: a session's id, that of an app outside Axiboard (client-id.ts), 'factory', or
 * null for the user. None of it for what was closed before the computer kept it. A todo has its `createdAt` too.
 */
type PlanMarks = { doneAt?: string; doneBy?: string | null };

/**
 * get-project-plan: the phases (plan-tracker.md up to 1.5) and the todos
 * (todos.md). Since 1.6 they are in the database, the paths name the files
 * they were, and `store` says where the plan is ('files' until it is moved),
 * with why a move failed and the backup folder. Since 1.7 the plan has no
 * text: `hasPlan` says it has phases. Since 1.8 what is done is in the
 * archive: the phases and todos here are all of them, the archived ones with
 * their `archivedAt`, and `archive` counts those.
 */
export type ProjectPlan = {
  plan: { phases: Phase[]; done: number; total: number; next: Phase | null };
  todos: PlanItem[];
  planPath: string;
  trackerPath: string;
  todosPath: string;
  hasPlan: boolean;
  hasTracker: boolean;
  hasTodos: boolean;
  archive?: { phases: number; phasesDone: number; todos: number; todosDone: number };
  store?: 'files' | 'db';
  migrationError?: string | null;
  backupDir?: string | null;
  /** From when what is closed has its date; null, or none from an older computer, while it has none. */
  datesSince?: string | null;
  /**
   * The sessions that started or ticked an entry, or an item of another list (issues, merge requests), oldest first; `file`
   * is 'plan', 'todos' or that list, `itemText` the entry's text.
   */
  links?: { file: string; itemText: string; sessionId: string; kind: string; at: string }[];
};

/**
 * One change of apply-plan-ops. `id`, `phase` and `after` are an entry's id,
 * or the `ref` of one added earlier in the same list; `after` null is the
 * first place, left out the last.
 */
export type PlanChange = {
  op: 'add_phase' | 'add_item' | 'add_todo' | 'set_done' | 'set_text' | 'delete' | 'restore' | 'archive' | 'unarchive' | 'move';
  id?: string;
  phase?: string;
  text?: string;
  done?: boolean | null;
  after?: string | null;
  ref?: string;
};

/** apply-plan-ops: `ids` maps each `ref` to the id of the entry it added; `plan` is get-project-plan's answer after the changes. */
export type PlanChangesAnswer = { ok?: boolean; error?: string; ids?: Record<string, string>; created?: string[]; plan?: ProjectPlan };

/** One Claude account of the computer: `id` is what get-usage, get-stats and a launch's claudeConfigDir take, `label` its folder for the screen. */
export type ClaudeAccount = { id: string; dir: string; label: string; signedIn: boolean };

/** get-claude-accounts: the known accounts, the default one first, and the one of the session asked about (`pending` while it is not known yet). */
export type ClaudeAccountsAnswer = { accounts: ClaudeAccount[]; current: string; pending: boolean; lastUsed?: string };
