// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The software factory: a pipeline that takes a piece of work (a plan phase or
// item, a todo, a GitHub issue) through intake, spec, build, gate, review and
// approval, and ends in a pull request (or its merge). The main process drives
// it (src/main/factory); these are the shapes main, the renderer and the phone
// share (@axiboard/shared: one copy, src/common/factory/types.d.ts re-exports it).
// Only types here: the logic is in the modules beside this file.

/** Where a piece of work comes from. */
export type FactorySource = 'plan' | 'todo' | 'issue';

/** Where a job is. Running stages hold a slot; waiting ones wait for a person or for another job; final ones are done. */
export type FactoryStage =
  | 'queued' // waiting for a free slot, the quota or a job it depends on
  | 'intake' // deciding whether and how much to build
  | 'needs-info' // a question only the user can answer
  | 'spec' // writing what to build and how to check it
  | 'build' // the builder changes the code in the job's worktree
  | 'gate' // the folder's check command, run by the engine
  | 'review' // the routed reviewers read the change
  | 'approve' // the approver: APPROVE or ESCALATE
  | 'merging' // the engine syncs, gates again and merges
  | 'pr-ready' // the pull request waits for the user's merge
  | 'needs-human' // a decision only the user can take
  | 'merged'
  | 'rejected'
  | 'stopped';

/** How far the factory goes alone: stop after the spec, at the pull request, or merge. */
export type FactoryLevel = 'spec' | 'pr' | 'merge';

/**
 * The four levels of autonomy the Factory tab offers (one choice, confirmed in a dialog):
 * manual (L0: you start each job, it stops after the spec), assisted (L1: you start each job, it goes
 * to the pull request), pr (L2: it also starts marked items and labeled issues by itself, and stops at
 * the pull request), merge (L3, the full autopilot: starts by itself and merges what it approves).
 * The level and the autopilot of the settings follow from it.
 */
export type FactoryAutonomy = 'manual' | 'assisted' | 'pr' | 'merge';

/** Who runs a stage: Claude Code (the default), Codex, or OpenCode (with OpenRouter's models: `openrouter/<id>`, and no other provider). */
export type StageProvider = 'claude' | 'codex' | 'opencode';

/** The stages a provider and a model are chosen for; review stands for every reviewer. */
export type ProviderStage = 'intake' | 'spec' | 'build' | 'review' | 'approve';

/** A model a provider offers (OpenRouter's list), as the settings show it. */
export interface ProviderModel {
  /** The id OpenCode takes after `openrouter/`. */
  id: string;
  name: string;
  /** Free to use (an id ending in `:free`, every price 0). */
  free: boolean;
  contextLength: number | null;
  /** Dollars per million tokens in and out; null when the price is not a plain number. */
  promptUsd: number | null;
  completionUsd: number | null;
  /** It can call tools: a stage needs it to read files and to give its answer. */
  tools: boolean;
  structuredOutputs: boolean;
  /** It goes away on this date (ISO), when the provider says so. */
  expiresAt?: string;
}

/** What this computer has for each provider other than Claude Code, as the settings show it. */
export interface ProviderStatus {
  codex: {
    available: boolean;
    version: string | null;
    /** How Codex is logged in: a ChatGPT plan (its quota can be read) or an API key (billed per token, no quota to read). */
    auth: 'chatgpt' | 'apikey' | null;
    /** Codex can run stages here (a version with permission profiles, on macOS); `why` says what is missing. */
    supported: boolean;
    why?: string;
  };
  opencode: { available: boolean; version: string | null };
  /** An OpenRouter key is saved in the app (never the key itself). */
  openrouterKey: boolean;
  /** The saved key was tried and this computer could not decrypt it (another keychain): it has to be saved again. Absent until a read has failed. */
  openrouterKeyUnreadable?: boolean;
}

/** One run of a stage: who ran it, on which model, and what it cost. */
export interface StageRunRecord {
  stage: string;
  provider: StageProvider;
  model: string;
  costUsd: number;
  /** The cost is worked out from the tokens and a price list, not what the provider billed. */
  costEstimated?: boolean;
  /** The provider reports no cost and no price list gives one (Codex): `costUsd` is 0 as a placeholder, never to be shown as a measured $0. */
  costNotMeasured?: true;
  /** The tokens of a run that is not measured, when they were read. */
  tokens?: { input: number; output: number };
  at: string;
}

/** Why a provider takes no new stage, and until when. The engine always sets `until`; the chip still reads a pause that has none. A person who changes the consent lifts a pause sooner. */
export interface ProviderPause {
  reason: string;
  until?: string;
}

/** When a job was in a stage: the Gantt view draws these. */
export interface StageSpan {
  stage: FactoryStage;
  startedAt: string;
  endedAt?: string;
}

/** A repository folder of the project as the factory uses it, with what it found by itself. */
export interface FolderView {
  path: string;
  baseBranch: string;
  /** The base branch was found in the repository (origin/HEAD or the checked out branch), not set. */
  baseAuto: boolean;
  /** The check command, or '' when none was set and none was found. */
  checkCommand: string;
  checkAuto: boolean;
  /** The repository has submodules (.gitmodules). */
  submodules: boolean;
  /** What is protected in the folder whatever the user lists: the built-in paths, and the repository's own files that the folder has. A job may not change them. */
  builtInPaths?: string[];
  /** The computer knows the settings of the folder's review: an older one refuses a save that names them. */
  reviewSwitches?: boolean;
  /** The computer knows the screenshot command of a folder; an older one refuses it. */
  screenshots?: boolean;
}

export type FactoryRisk = 'low' | 'medium' | 'high';
export type FactorySurface = 'ui' | 'security';
export type ReviewerRole = 'code' | 'security' | 'ux' | 'ui';
export type ModelAlias = 'haiku' | 'sonnet' | 'opus' | 'fable';

/** Why a job waits for the user in needs-human. */
export type HumanReason =
  | 'spec-review' // level 'spec': the user approves the spec
  | 'blocked' // the builder could not meet the spec
  | 'gate' // the check command failed in the last round
  | 'rounds' // reviewers still want changes after the last round
  | 'escalation' // the approver or a rule of the engine asks for a person
  | 'merge' // the merge failed (conflict, gate after sync, GitHub)
  | 'error' // a stage failed to run (the CLI, git, gh)
  | 'dependency' // the job it depends on was rejected or stopped
  | 'safety'; // the engine saw something it does not allow (a push outside the job branch)

/** One piece of work, the same shape whatever its source. */
export interface WorkItem {
  /** `<source>:<id>`, unique within a project. */
  key: string;
  source: FactorySource;
  /** The plan entry id (phase or item), the todo id, or the issue number. */
  id: string;
  /** For a plan entry: a phase or one of its items. */
  planKind?: 'phase' | 'item';
  /** For a plan item: the id of its phase. */
  phaseId?: string;
  /** One line. */
  title: string;
  /** The text the stages read as quoted data (a phase's items, an issue's body and trusted comments). */
  body: string;
  url?: string;
  /** The folder the work is for, when the source says it. */
  folder?: string;
  provenance: WorkProvenance;
}

export interface WorkProvenance {
  /** Issues: who opened it. */
  author?: string;
  /** Issues: OWNER, MEMBER, COLLABORATOR, CONTRIBUTOR, NONE... */
  authorAssociation?: string;
  /** Issues: who put the label on. */
  labeledBy?: string;
  /** Whether the autopilot may start it by itself (plan and todos always; issues by who labeled them). */
  trusted: boolean;
}

/** What the engine remembers of what it did by itself to get a job going again: every one is counted, so none goes on for ever. */
export interface JobRecovery {
  /** Rounds given to a conflict with another branch, or to checks that failed once the base branch came in. */
  mergeRounds?: number;
  /** The commit whose checks on GitHub the merge waits for and since when it does, the head of the base branch it holds, and since when any commit is waited for; `unmergeable` since when GitHub does not say the pull request may be merged now. */
  awaiting?: { commit: string; from: string; base: string | null; since: string; unmergeable?: string };
  /** The commit sent to the project's merge queue, its entry there, and the test files it changes; `left`: not waited for, but the queue did not let it go. */
  queued?: { commit: string; entry?: string; tests: number | null; left?: boolean };
  /** The commit of the base branch whose own checks fail: the job waits in the queue until the branch moves. */
  redBase?: string;
  /** A person started the job although the checks of the base branch fail. */
  anyway?: boolean;
  /** What the last failed round failed for (failure-signature.ts), and in how many rounds in a row. */
  failure?: { signature: string; times: number };
  /** The second opinions asked when the job was about to stop, each with what the engine did with it. */
  opinions?: { signature: string; move: RecoveryMove; at: string }[];
  /** What the job had cost when a person let it go on past its cap: the cap counts from there. */
  capFrom?: number;
  /** The rounds given to what happened on the ready pull request, until when it was read, and the checks the last one was for. */
  follow?: { rounds: number; at: string; checks: string };
  /** What the factory goes on with when nobody answers its question by then. */
  assume?: { text: string; until: string };
  /** What it went on with, and since when a late answer counts as feedback. */
  assumed?: { text: string; at: string };
}

/** What the engine may do with a job that is about to stop, instead of asking a person. */
export type RecoveryMove = 'retry' | 'round' | 'respec' | 'person';

/** The verdicts of the reviewers of the current round. */
export type ReviewState = 'pending' | 'PASS' | 'CHANGES';

export interface FactoryJob {
  /** `<seq>-<slug>`, unique within a project. */
  id: string;
  projectId: string;
  seq: number;
  item: WorkItem;
  /** The repository folder the job works on (absolute). */
  folder: string;
  stage: FactoryStage;
  /** The stage a stopped job was in, or the one an error happened in, to resume or retry. */
  resumeStage?: FactoryStage;
  level: FactoryLevel;
  round: number;
  roundLimit: number;
  risk?: FactoryRisk;
  surfaces: FactorySurface[];
  reviewers: Partial<Record<ReviewerRole, ModelAlias>>;
  reviews: Partial<Record<ReviewerRole, ReviewState>>;
  gate?: 'PASS' | 'FAIL';
  /** The base branch (main) and the job branch. */
  baseBranch: string;
  branch?: string;
  worktree?: string;
  /** Stacked jobs: the job this one builds on, while that one is not merged. */
  parentJobId?: string;
  /** Work item keys the intake said this job depends on. */
  dependsOn: string[];
  /** Paths the spec expects the job to change: jobs whose paths overlap are built one after the other. */
  touches?: string[];
  pr?: { number: number; url: string };
  /** The builder's session, resumed each round. */
  builderSessionId?: string;
  /** Who runs the builder's session (claude when not set): a session is never resumed on another provider. */
  builderProvider?: StageProvider;
  /**
   * How the repository was before an OpenCode build, until the build has been checked: a hash of its git config and hooks, and
   * the job branch on the remote (null: not there; left out: no remote). `reported`: the job stopped for a person over it.
   */
  builderBaseline?: { config: string; branch?: string | null; reported?: boolean };
  /** Who ran each stage of the job, with which model and at what cost, in the order they ran. */
  runs?: StageRunRecord[];
  /** What the user must answer or decide (needs-info, needs-human). */
  question?: string;
  humanReason?: HumanReason;
  /** What a job waits for from outside the factory: the base branch, whose own checks fail (in the queue), or the checks of its pull request (at the merge). */
  waitsFor?: 'base' | 'checks' | 'queue';
  recovery?: JobRecovery;
  /** The last error, for a stage that failed to run. */
  error?: string;
  costUsd: number;
  /** Every stage the job went through, with its start and end. */
  stages?: StageSpan[];
  createdAt: string;
  /** When the job left the queue for its first stage (the daily cap counts these). */
  startedAt?: string;
  updatedAt: string;
  endedAt?: string;
}

export interface FolderSettings {
  /** The checks: tests, lint, typecheck, build. Run in the worktree; exit 0 passes. */
  checkCommand: string;
  /** Run once in a new worktree before anything else (npm ci). */
  setupCommand: string;
  baseBranch: string;
  /** Globs (* within a segment, ** across) a branch may not change. */
  protectedPaths: string[];
  /** 'conventional': commit messages must be `<type>(<scope>): <subject>`. */
  commitStyle: 'conventional' | 'free';
  /** Index each job's worktree as a code graph (CBM) after its setup and delete it with the worktree. Off: the judges read the main folder's graph. */
  worktreeGraph: boolean;
  /** The reviewers' diff lists lock files without their content. Left out (an older computer) is on. */
  leaveLockFilesOut?: boolean;
  /** A job that removes test files goes to a person. Left out (an older computer) is on. */
  askOnTestRemoval?: boolean;
  /** Takes screenshots of the change for the UX and UI reviewers, into the folder AXIBOARD_SHOTS_DIR names; '' takes none. Left out by an older computer. */
  screenshotCommand?: string;
}

/** How far the factory goes by itself (factory-rules.ts says what each one is for). */
export interface FactoryRules {
  checksWaitMinutes: number;
  /** Dollars a job, and a day, may spend; 0 is no cap. */
  jobBudgetUsd: number;
  dayBudgetUsd: number;
  /** The autopilot queues nothing while this many pull requests wait for a person; 0 is no limit. */
  maxOpenPrs: number;
  /** A stage that is silent for this long is stopped and started again; 0 is never. */
  stallMinutes: number;
  /** A question waits this long for a person, then the factory goes on with what it would answer; 0 is for ever. */
  questionHours: number;
  checkBase: boolean;
  recover: boolean;
  /** Follow a ready pull request (its checks, what reviewers ask for), and the base branch after a merge of the factory's own. */
  followPrs: boolean;
  /** The autopilot adds a todo of its own when the checks of the base branch fail on GitHub. */
  findRedCi: boolean;
  /** The autopilot adds a todo of its own for a serious Dependabot alert that has a fix. */
  findDependabot: boolean;
  /** What an item is too large for goes to the todos, as parts of its own. */
  splitWork: boolean;
  /** Once a week the last jobs are read for lessons, as todos for the user to approve. */
  lessons: boolean;
  /** A builder on Claude Code runs in its sandbox: it writes only in its worktree and what a commit and the package managers need. */
  sandboxBuilder: boolean;
}

export interface FactorySettings {
  /** The user enabled the factory for this project (the consent dialog). */
  enabled: boolean;
  enabledAt?: string;
  /** The level of autonomy; level and autopilot below follow from it. */
  autonomy?: FactoryAutonomy;
  level: FactoryLevel;
  /** Typed consent for merging alone (level 'merge'). */
  mergeConsentAt?: string;
  /** Typed consent for working to the pull request on a base branch without protection. */
  unprotectedConsentAt?: string;
  autopilot: boolean;
  autopilotConsentAt?: string;
  /**
   * The project offers OpenCode (experimental). Off unless true: while no project offers it the app starts no `opencode` process,
   * reads no model list and shows nothing of OpenCode but its switch. Set by the engine alone, never by a patch or the phone.
   */
  opencodeOffered?: boolean;
  /** Who runs each stage; a stage left out runs on Claude Code. */
  providers?: Partial<Record<ProviderStage, StageProvider>>;
  /** The model of each stage that runs on Codex or OpenCode (for OpenCode: provider/model, such as openrouter/<id>). */
  providerModels?: Partial<Record<ProviderStage, string>>;
  /** Consent that this project's code may go to the provider (Codex: OpenAI; OpenCode: the provider of each model). */
  /** `opencodeBuilder`: the consent for OpenCode was given knowing it may build (an earlier one covered the judges only). */
  providerConsents?: Partial<Record<'codex' | 'opencode' | 'opencodeBuilder', string>>;
  /** Paused by the user or by the breaker: no new stage starts (kept across restarts). */
  paused?: boolean;
  /** Why it is paused, when the engine paused it (the breaker, Stop all): the tab shows it beside the chip. */
  pausedWhy?: string;
  /** When the user last looked at the tab: the report covers what happened after it. */
  seenAt?: string;
  /** Jobs in a row that ended needing a person for a failure; the breaker pauses the project at 3. */
  failedInARow?: number;
  /** The breaker's pause: how long it lasts, until when, and (once it is over, one job at a time) the jobs that ended well since. */
  breaker?: { waitMinutes: number; until?: string; passed?: number };
  /** The folder a job works on when its source names none. */
  defaultFolder?: string;
  folders: Record<string, FolderSettings>;
  issueLabel: string;
  /** Bot logins whose label starts an issue by itself (production errors). */
  trustedBots: string[];
  concurrency: number;
  /** The highest concurrency the field accepts (the user's own ceiling). */
  maxConcurrency?: number;
  /** A new stage starts, beside running ones, only while the machine has room. */
  resources?: { maxLoadPerCpu: number; minFreeMemoryMb: number };
  /** The Gantt view is offered beside the board. */
  gantt?: boolean;
  maxRounds: number;
  dailyJobs: number;
  /** Pause when the 5-hour window is at least this full (percent). The week's window pauses at 95%, fixed (quota.ts). */
  quotaPausePercent: number;
  /** Run even when the quota cannot be read. */
  runWithoutQuota: boolean;
  /** Hours the autopilot may start work, local time, [from, to). Null: any time. */
  hours: { from: number; to: number } | null;
  models: { intake: ModelAlias; spec: ModelAlias; build: ModelAlias; approve: ModelAlias };
  /**
   * Dollar caps of one run of a stage (API-equivalent). Claude Code takes it as `--max-budget-usd`, and an OpenCode run is stopped
   * when its cost passes it. Codex has no cap: its cost is not priced here (always $0), so a Codex run is held by its time limit.
   */
  budgets: { judgeUsd: number; buildUsd: number };
  /** How far the factory goes by itself; the defaults hold for what is left out. An older desktop has none: the phone then shows none. */
  rules?: FactoryRules;
}

/** What a stage run reports to the engine. */
export type StageOutcome =
  | { stage: 'intake'; decision: 'ACCEPT' | 'NEEDS-INFO' | 'REJECT'; question?: string }
  | { stage: 'spec' }
  | { stage: 'build'; status: 'READY' | 'BLOCKED'; blocked?: string }
  | { stage: 'gate'; pass: boolean; why?: string }
  | { stage: 'review'; changes: ReviewerRole[]; repeated?: string }
  /** `unmet`: the acceptance criteria an approver who approves says are not met: the change goes back to the builder. */
  | { stage: 'approve'; decision: 'APPROVE' | 'ESCALATE'; question?: string; unmet?: string[] }
  /** `again`: the builder can put right what stopped the merge, and still has a round for it. */
  | { stage: 'merging'; ok: boolean; error?: string; again?: boolean };

/** What the user does to a job. */
export type HumanAction =
  | { op: 'answer'; text: string } // needs-info
  | { op: 'feedback'; text: string } // needs-human or pr-ready: another build with a new round budget; build: the builder at work stops, reads it and goes on in the same round
  | { op: 'approve-spec' } // needs-human / spec-review
  | { op: 'retry' } // needs-human / error, or stopped: run the stage again
  | { op: 'reject'; reason: string }
  | { op: 'stop' };

/** The usage window the engine paces itself on. */
export interface QuotaView {
  /** Percent of the 5-hour window used, or null when unknown. */
  sessionPercent: number | null;
  weekPercent: number | null;
  resetsAt: string | null;
  /** Why no new stage starts, or null. */
  pausedBy: 'quota' | 'unreadable' | null;
}

/** A job as the tab and the phone show it. */
export interface FactoryJobView extends FactoryJob {
  /** A stage of the job is running now. */
  active: boolean;
}

/** The state of a project's factory, sent whole on every change. */
export interface FactoryState {
  projectId: string;
  settings: FactorySettings;
  /** The user paused the factory: no new stage starts. */
  paused: boolean;
  jobs: FactoryJobView[];
  /** Work item keys marked for the factory. */
  marks: string[];
  quota: QuotaView | null;
  running: number;
  startedToday: number;
  /** Jobs of this project merged so far (the report and Ask show it; no level waits for it). */
  mergedCount?: number;
  /** The providers other than Claude Code on this computer. */
  providers?: ProviderStatus;
  /** A provider that takes no new stage after a quota or login error (its jobs wait; Claude Code's quota is `quota`). */
  providerPause?: Partial<Record<StageProvider, ProviderPause>>;
  /** What the quota of a provider other than Claude Code reads, when it has one to read. */
  providerQuota?: Partial<Record<StageProvider, QuotaView>>;
  /** No new stage starts because the machine is busy (CPU or memory over the thresholds), or because the day's dollars are spent. */
  waitingFor?: 'resources' | 'budget';
  /** What the stages of today cost so far, in dollars, when the day has a cap. */
  spentToday?: number;
  /** The machine's load and free memory, as the engine last read them. */
  resources?: { load: number; cpus: number; freeMb: number };
  /** The folder a job works on when its item names none (found by itself unless set). */
  defaultFolder?: string | null;
  /** The project's repository folders, with their base branch and check command. */
  folders?: FolderView[];
  /** What happened since the user last looked at the tab, or null when nothing did. */
  report?: FactoryReport;
}

/** The morning report: what the factory did while the user was away. */
export interface FactoryReport {
  since: string;
  merged: { jobId: string; title: string }[];
  prReady: { jobId: string; title: string }[];
  needsYou: { jobId: string; title: string }[];
  stopped: { jobId: string; title: string; why: string }[];
  /** Decisions the approver took alone (APPROVE that went on without the user). */
  decided: { jobId: string; title: string; decision: string }[];
  /** Jobs that were about to stop and went on by a second opinion, with what was done. An older desktop has none. */
  recovered?: { jobId: string; title: string; why: string }[];
  /** What the jobs that ended in the last 30 days took, on average; `costUsd` is left out when none was measured. An older desktop has none. */
  measures?: { jobs: number; rounds: number; interventions: number; costUsd?: number };
}

/** What Ask the factory answers: a reply, and at most one action the user may confirm. */
export interface FactoryAskAnswer {
  answer: string;
  /** An action the user can run with one click after reading it; never run without that click. */
  proposal: {
    label: string;
    action: unknown;
    /** What the action does, written by the engine from the action itself (never the model's words): what the user confirms. */
    description: string;
  } | null;
}

/** Whether a folder can take factory jobs, and how far they may go. */
export interface FactoryPreflight {
  ok: boolean;
  /** The folder has no GitHub remote: jobs end at a ready branch. */
  local: boolean;
  maxLevel: FactoryLevel | null;
  repo: string | null;
  /** `blocking: false` marks a note: when it is not ok it does not hold the folder back (the default is blocking). */
  items: { key: string; ok: boolean; text: string; blocking?: boolean }[];
}

/** A provider's model list: the models, when it was read, and whether it is an older copy because reading failed. */
export interface FactoryModels {
  models: ProviderModel[];
  readAt: string;
  stale: boolean;
}
