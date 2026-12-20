# The software factory

For whoever works on the engine. What a user sees is in [guide.md](guide.md#software-factory). Where this text and the code differ, the code is right: fix the text.

## What it is

A project's **Factory** tab runs a pipeline that takes one piece of work (a work item) to a pull request, or to its merge, without anyone at the keyboard. A work item is a plan phase or plan item, a todo, or a GitHub issue. Agents judge and write code; the engine decides. The engine keeps the state, runs the check command, pushes, opens and readies the pull request, merges, and applies every rule below. An agent never moves a job from one stage to another: it answers in a fixed shape, and the engine reads the answer.

Everything runs in the main process (`src/main/factory`), on the same computer as the app, through the CLIs the user already has (`claude`, `codex`, `opencode`, `gh`, `git`). Nothing runs unless the user turned the factory on for that project and the app is open.

## The stages and the state machine

`FactoryStage` (`src/common/factory/types.d.ts`) has fourteen values.

| Group | Stages | Meaning |
|---|---|---|
| Waiting | `queued`, `needs-info`, `needs-human`, `pr-ready` | Hold no slot. They wait for a free slot, a parent job, or a person. |
| Running | `intake`, `spec`, `build`, `gate`, `review`, `approve`, `merging` | Hold a slot. A step runs for each. |
| Final | `merged`, `rejected`, `stopped` | A job does not leave them alone. A person can resume a stopped one. |

`RUNNING_STAGES`, `WAITING_STAGES` and `FINAL_STAGES` in `src/common/factory/transitions.ts` are the sets. The moves are pure functions there (`afterOutcome` for what a stage reports, `afterHuman` for what a person does, `afterError` for a stage that failed to run). They return the next state or a refusal and never change the job. The engine applies the result in one place, `apply` in `engine-core.ts`: it re-reads the job, drops the result if the job moved on, saves the job, writes an event, tells the windows (`factory-changed`) and notifies a person when the new stage needs one. A key a move does not set again (`question`, `humanReason`, `resumeStage`, `error`, `endedAt`) is cleared.

The normal flow:

| From | To | When |
|---|---|---|
| `queued` | `intake` | A new job gets a slot (`moveNew`). |
| `queued` | its `resumeStage` | A job that waited for a parent or for a job on the same paths may go on (`moveWaiting`). |
| `intake` | `spec` | ACCEPT. |
| `intake` | `needs-info` | NEEDS-INFO: one question for the person. An answer goes back to `intake`; for an issue it may be a comment on the issue by a person who can write to the repository. |
| `intake` | `rejected` | REJECT; the reason is kept on the job. |
| `spec` | `build` | The level is `pr` or `merge`. Round 1 starts with the whole budget of rounds. |
| `spec` | `needs-human` (`spec-review`) | The level is `spec`. Approving the spec starts the build; feedback writes the spec again. |
| `build` | `gate` | The builder said READY and the engine found the tree clean and the commit messages in order. |
| `build` | `needs-human` (`blocked`, `safety`) | The builder said BLOCKED; or a branch or tag on the remote received the job's commits. |
| `gate` | `review` | The check command passed and no protected path or `package.json` script moved. |
| `gate` | `build` | The gate failed and a round is left; else `needs-human` (`gate`). |
| `review` | `approve` | Every reviewer said PASS. |
| `review` | `build` | A reviewer said CHANGES and a round is left; else `needs-human` (`rounds`). |
| `approve` | `merging` / `pr-ready` | APPROVE, at level `merge` or `pr`. |
| `approve` | `needs-human` (`escalation`) | ESCALATE, or a mandatory rule fired. |
| `merging` | `merged` | The merge went through. |
| `merging` | `needs-human` (`merge`) | Conflict, checks failing after the sync, or GitHub refused. |
| `merging` | `pr-ready` | Merging alone is no longer allowed, or the job is stacked on an open parent. |
| `pr-ready` | `merged` / `rejected` | The reconcile found the pull request merged or closed. A local folder ends when its branch is merged. |
| `pr-ready`, `needs-human` | `build` | Feedback: round + 1, and the budget of rounds starts again from there. |
| `needs-human` | a running stage | Retry runs again the stage that failed (`resumeStage`). |
| any open stage | `stopped` | A person stopped it (`resumeStage` remembers where). Retry brings it back. |
| any open stage, `stopped` | `rejected` | A person rejected it; its pull request is closed and its worktree removed. The reason they typed is kept on the job (the card and the drawer show it) and in its `reject-1.md`. |

A round is one build followed by its gate and review. `maxRounds` is 1 to 5, 3 by default. `roundLimit` is on the job, so a change of the setting does not touch jobs already running.

A job that depends on an open job of its own folder (the intake's `dependsOn`; a branch of another repository cannot be built on) waits in `queued` and is stacked on its parent once the parent is `pr-ready` (chains of 3 at most). A job whose spec says it touches paths another building job of the same folder touches (`touches`, compared as path prefixes) waits in `queued` with `resumeStage: 'build'`. If a parent ends rejected or stopped, the child goes to `needs-human` (`dependency`). `engine-wait.ts` has these rules.

A stage that fails to run (the CLI, git, gh, an answer that does not fit its schema) becomes `needs-human` with the reason `error` and `resumeStage`; a person retries it. A stage run that fails for a rate limit or a passing fault is tried once more after a wait, if the provider says which kind of failure it was (`stage-run.ts`, `runOrRetry`).

## The files

| Where | What |
|---|---|
| `src/common/factory/` | Pure logic that main and the renderer share. `types.d.ts` (re-exports the shapes, which are in `shared/src/factory-types.ts`), `transitions.ts` (the moves), `settings.ts` (`normalizeFactorySettings`; the defaults and the small questions asked of settings are in `shared/src/factory-settings.ts`), `protected-paths.ts` (the built-in and the repository's protected paths), `escalation.ts` (glob matching, mandatory escalations), `route.ts` (which reviewers), `base-ref.ts` (what a job's change is measured from), `attribution.ts` (what says an assistant wrote a text), `work-item.ts` (keys, job ids), `stage-files.ts` (the Markdown each stage leaves), `outputs.d.ts` (the answers of the stages), `action-limits.ts` (the size limits of a request). |
| `src/common/ipc/factory-api.d.ts` | The part of `window.api` for the factory. |
| `src/main/factory/` | The engine and its parts. `engine.ts` builds it; `engine-core.ts` holds `apply`; `engine-tick.ts` is the tick; `engine-steps.ts` (intake, spec, review, approve), `engine-build.ts` (build, gate, the pull request), `engine-finish.ts` (merge, reconcile, stacked jobs), `engine-actions.ts` (what a person does), `engine-autonomy.ts`, `engine-settings.ts` (consents, settings), `engine-provider.ts` (provider pauses), `engine-breaker.ts`, `engine-wait.ts`, `engine-folders.ts`, `engine-report.ts`, `engine-runs.ts`. The stage runner is `stages.ts` with `stage-run.ts`, `stage-review.ts`, `stage-build.ts`, `stage-item.ts`, `prompts.ts`, `schemas.ts`. The runners of the providers are `claude-*` (with `claude-errors.ts`, which reads why a run failed), `codex-*`, `opencode-*`, `openrouter-*`, joined by `agent-run.ts` and `agent-stage.d.ts`. Also `gate.ts`, `git-ops.ts`, `git-branch.ts`, `github.ts`, `sources.ts`, `autopilot.ts`, `quota.ts`, `machine.ts`, `graph.ts` (which graph a job reads) with `graph-server.ts` and `graph-tools.ts` (the server that confines a run to it), `preflight.ts`, `folder-detect.ts`, `ask.ts`, `store.ts`, `job-files.ts`, `ipc.ts`. |
| `src/main/app/factory-*.ts` | The wiring: `factory-wiring.ts` builds the store, runners and engine from what `main.ts` has and registers the handlers (`createFactory`, started with the app and stopped when it quits); `factory-launch.ts` runs a command out of sight in the project's shell, environment and Claude account (the check, the setup, the finders of `claude` and `codex`); `factory-opencode.ts` is OpenCode as a provider (runner, model list, key, status). |
| `src/main/remote-factory.ts`, `remote-factory-checks.ts`, `remote-factory-dto.ts` | What a paired phone may ask (every op of the Factory tab but `open-session`, each field checked before the engine hears of it), and the state it gets (the whole settings, the folders, the providers, the marks; never the OpenRouter key). The shapes are `shared/src/remote/dto-factory.ts`. |
| `src/renderer/views/factory/` | The Factory tab (see `src/renderer/README.md`). `factory-island.tsx` mounts it. The pure parts, which the phone reads too, are in `shared/src/factory-*.ts`: the words (`factory-labels`, `factory-consent-text`, `factory-provider-text`, `factory-field-text`, `factory-run-text`), the rules of the board, the Gantt view, the queue, the log, the job's buttons (`factory-board-model`, `factory-gantt-model`, `factory-queue-lists`, `factory-log-text`, `factory-job-actions`), the settings form and its patch (`factory-settings-draft`, `factory-settings-adjusted`) and the model list (`factory-model-list`, `factory-provider-choice`). The row marks, the Start menu entry and the pull request banner are in `views/project-page` and `views/pull-requests`. |
| `companion/src/components/project/tabs/FactoryTab.tsx`, `companion/src/factory/` | The same tab on the phone and in Axiboard Remote. |

`src/main/main.ts` only creates the factory and starts and stops it. Its file cap is full: add nothing to it.

## The data

Everything the factory keeps is in the app's data folder (`<data folder>`; the dev data folder under `npm run electron-dev`). These names are read by other programs or by the phone: change one only on purpose.

| What | Where |
|---|---|
| Jobs | Table `factory_jobs` (`projectId`, `id`, `seq`, `stage`, `data` as JSON, `updatedAt`). |
| Events | Table `factory_events`: one row each time a job changes (`kind`, `data`, `at`). |
| Settings | Table `factory_settings`: one JSON row for each project, always read through `normalizeFactorySettings`. |
| Marks | Table `factory_marks`: the work item keys marked for the factory. |
| Last good usage reading | Table `factory_quota`: for each account, so a restart has a stand-in while the endpoint is rate limited. |
| A job's files | `<data folder>/factory/jobs/<projectId>/<jobId>/`. `item.md`, `intake.md`, `spec.md`, `build.md`, `decision.md`, the logs of each stage (the live stream of the agent, which begins at its first JSON line: what the user's login shell prints before it is left out, for Claude Code, Codex and OpenCode alike), `answer-N.md` and `feedback-N.md` (what a person said), `merge-conflict.log`, and `round-N/` with `checks.md`, `checks.log`, `diff.patch`, `review-<role>.md`, `review-<role>.log`. A name must match `[a-z0-9-]+.(md|log|patch|json)`, one folder deep: nothing a job or a page says can leave the folder (`job-files.ts`). |
| Worktrees | `<data folder>/factory/worktrees/<projectId>/<jobId>`: never inside the user's repositories. |
| Branches | `job/<id>` in the folder's repository. The id is `<seq>-<up to four words of the title>` and never holds a word that says an assistant wrote it. |
| OpenRouter models | `<data folder>/factory/openrouter-models.json`: the model list, kept an hour. |
| OpenRouter key | The app setting `factoryOpenrouterKey`: the key encrypted with the system keychain, in base64 (`openrouter-key.ts`). It goes through Electron's asynchronous safeStorage, so the app goes on while macOS asks for the keychain: the Save button waits for the answer, a refusal or a failure is said in words and nothing is saved, and the status of the settings only says that a key is saved, without decrypting it (once a read has failed, it adds that this computer cannot read it, and the tab says to save it again). A key saved by an earlier build with the synchronous calls is the same bytes and is read as before; one that cannot be decrypted (another keychain) is not asked for again for five minutes, and a stage that needs it says to save it again. Of two saves at once the last wins, Forget cancels a save that is waiting, and quitting leaves nothing written. It is never sent back to a page or a phone. |
| Code graphs | CBM's own cache, one graph for each worktree that asked for one, named `<folder graph>-wt-job-<first 8 characters of the id>`. |

A job holds its `item` (the work item as read), `folder`, `stage`, `level`, `round` and `roundLimit`, the intake's `risk`, `surfaces`, `reviewers` and `dependsOn`, the spec's `touches`, the `branch`, `worktree`, `pr`, the builder's `builderSessionId` and `builderProvider`, the `runs` (who ran each stage, on which model, at what cost; the last 100), `stages` (when each stage started and ended: the Gantt view draws them), `question` and `humanReason`, `costUsd`, and dates. `startedAt` is when it first left the queue, which the daily cap counts.

## The four levels of autonomy and the consents

One choice, per project, in the run bar. `autonomy` decides two older settings, `level` (how far a job goes) and `autopilot` (whether the factory starts work by itself); `normalizeFactorySettings` writes all three, and settings stored before the four levels are read through `autonomyOf`.

| Level | `level` | `autopilot` | Who starts jobs | Where a job stops |
|---|---|---|---|---|
| L0 `manual` | `spec` | off | the user | after the spec, for the user to approve |
| L1 `assisted` | `pr` | off | the user | at the pull request |
| L2 `pr` | `pr` | on | the factory too | at the pull request |
| L3 `merge` | `merge` | on | the factory too | after the merge |

A run can name a level for itself (`enqueue` with `level`), never above the project's.

Consents are timestamps in the settings. Each is set by the engine alone: a patch of the settings cannot set one (`OWN_KEYS` in `engine-settings.ts`).

| Consent | Given by | Needed for |
|---|---|---|
| `enabledAt` | the Enable dialog | anything. Revoking turns the factory off. |
| `autopilotConsentAt` | stepping up to L2 or L3 (or `consent autopilot`) | L2 and L3. L3's own consent implies it. |
| `mergeConsentAt` | stepping up to L3, with the project's name typed | L3. |
| `unprotectedConsentAt` | a typed consent | working to a pull request on a base branch that has no protection. |
| `providerConsents.codex`, `.opencode` | the provider's dialog | any stage on that provider. OpenCode's needs `opencodeOffered` first. |

Going to L3 also needs 10 jobs of the project merged (`MERGES_NEEDED`), for the project's level and for a run that names `merge` alike. Going down never asks, whatever road it takes: the dialog's step (`setAutonomy`), a save of the settings that lowers the level or switches the autopilot off (`saveSettings`), or taking a consent back (`revoke`). The typed merge consent goes, and the autopilot's goes when the new level does not use it; a step down from L3 that had only the typed consent leaves the autopilot's consent in its place (`lowerSettings`), so the settings still save. Open jobs follow (`lowerJobs`): the ones that were to merge fall back to a pull request (`stopMerging`), and at L0 the ones that have not finished their spec (queued, intake, needs-info, spec) stop after it. Jobs already building keep their level, and a spec that is being written when the level goes down is read at the new one. A paired phone does what the tab does, with the same words and the same limits: the engine asks for the typed name, the ten merged jobs and every consent whoever sends the request. A phone that names no level when it queues work (an older one) queues up to `pr`, whatever the project's level.

## The gates, the protected paths and the escalations

**The gate** (`gate.ts`) runs the folder's check command in the job's worktree, through the user's shell (`sh -c`), 30 minutes at most. The command is the folder's setting, or else the one found in its files (`npm test`, `pnpm test`, `yarn test`, `cargo test`, `go test ./...`, `pytest`, `make test`; `folder-detect.ts` reads files and never runs anything). It never comes from the branch. The shell's startup text is cut from the output by a marker line the command prints first. The gate passes only when the command exits 0, no file under a protected path was changed, removed, renamed or added (a rename counts at both paths), and the scripts of any `package.json` (and the configuration of the tools that check it: `jest`, `eslintConfig`, `c8`, `husky`...) are unchanged. Protected paths come from three places (`protected-paths.ts`). The built-in list, the same in every project (hooks, CI, agent settings, `eslint-suppressions.json`, `.cbmignore`, `local.sh` (normally untracked, so a rule read from the base commit would miss it), the lint, type and test configuration at any depth of a monorepo, and the files that define the check commands the factory finds by itself: a Makefile, `pytest.ini`, `tox.ini`, `setup.cfg`, `conftest.py`, `.cargo/`), always applies. The folder's own list (the settings) is added to it: a folder starts with none, and a list saved by an earlier build with the built-in paths copied into it keeps only what the user added. The files that only some repositories have (`.*-baseline.json`, `scripts/hooks.ts`, `scripts/third-party-extra.js`, `shared/src/remote-protocol.ts`, the gate files of Axiboard's own repository) are protected where the base commit has them: the gate lists the trees of the base commit with git (`treeNames`), never the job's branch, so a branch cannot drop a protection by deleting the file; when git cannot be read, all of them apply. The state's folder view carries `builtInPaths` (the built-in list and the repository's files the folder has), so the settings can show them apart from the user's own. A gate that fails sends the job into another round: the builder reads `checks.md`. The check runs again before a merge, after the base branch was merged into the branch.

**Mandatory escalations** (`escalation.ts`, `mandatoryEscalations`). Whatever the approver says, an APPROVE becomes an ESCALATE when the branch touches: CI or workflow files, the git hooks, a lockfile or a dependency list (`package.json` dependencies, and the manifests of the other ecosystems the factory detects: `requirements*.txt`, `Pipfile`, `pyproject.toml`, `setup.py`, `Cargo.toml`, `go.mod`, `pom.xml`, `build.gradle*`, `Gemfile`, `composer.json`), package manager or submodule configuration, a migration or `.sql`, the remote protocol, `shared/` (or `shared/` and `companion/` together, or the `sharedRef` pin), a submodule pointer, deploy or hosting configuration, a signing script, the version of a `package.json`, a quality baseline or lint suppression file, the licence, or a path whose words say auth, login, payment, billing, permission, credential, secret, token, password and the like. The question to the person lists the reasons.

**Other places a person is asked.** A diff cut at 400 KiB means the approver is told, and the job never merges alone (it stops at the pull request). `needs-human` has nine reasons (`HumanReason`): `spec-review`, `blocked`, `gate`, `rounds`, `escalation`, `merge`, `error`, `dependency`, `safety`.

**Safety.** The builder is told not to push, and its tool rules deny `git push`, `gh` and `git remote` (Claude Code), or run with the network off (Codex). That is a deterrent, not a sandbox: the builder runs code with the user's rights. So the engine looks at the remote's branches and tags before and after every build; if one moved to a commit the job branch holds, the job stops in `needs-human` (`safety`). Before a push or a merge it checks that HEAD is the tip of the job branch. The engine alone pushes, and only `job/<id>`, without force.

**What goes out on GitHub.** Pull request titles and bodies, commit messages and comments are checked for anything that says an assistant wrote them (`attribution.ts`). Titles lose emoji and stop at 100 characters. The engine writes fixed sentences plus, at most, a 300-character excerpt of what an agent said, with absolute paths replaced by `[path]` (`engine-text.ts`). The output of git, gh and the checks never goes out. The body's "What changes" list is the spec's requirements (its summary when it has none), as many whole items as fit in 300 characters (`publicList`). The pull request is a draft until the job is `pr-ready`; its body says `Closes #N` for an issue and `Depends on #N` for a stacked job.

**Merging** (`engine-finish.ts`). Only at level `merge`, with the consent, on a GitHub repository whose base branch requires pull requests (a fresh preflight must say `maxLevel: merge`), with no open parent, and an uncut diff. It merges the base branch into the branch, runs the gate again, looks at the remote head again (twice at most), pushes, asks GitHub up to five times, two seconds apart, to show the pushed commit as the head of an open, ready pull request into the base branch, then runs `gh pr merge --merge --match-head-commit`. Axiboard's own repository never merges alone in this version (`ownRepoCap` in `preflight.ts`); a folder with no GitHub remote ends at a ready branch. A GitLab `origin` counts as no GitHub remote, and so does a GitHub remote that is not named `origin` (the factory fetches and pushes `origin` only; `repoOf` in `src/main/app/factory-wiring.ts`, which asks for `origin` by name, so a GitHub `origin` is the repository of the folder even when gh's default repository, `gh repo set-default`, names another remote). After a merge, the plan item or todo is ticked (an issue closes with its pull request), the worktree and its graph go, and stacked children move onto the base branch.

**The preflight** (`preflight.ts`) is what the settings show for each folder and what stops a job from taking a worktree: `gh` reads the repository and the user can write to it, merge commits are allowed, the base branch is protected (or the user accepted the risk), commits can be signed without a prompt, a check command exists, `claude` is installed. A failing check on the base's latest commit is a note that never blocks. It is kept ten minutes, and forgotten at once when a consent changes or when the check command or the base branch of a folder is saved.

## The queue and its three sources

`WorkItem` is one shape for three sources (`sources.ts`). Its key is `<source>:<id>`.

| Source | Key | What it is |
|---|---|---|
| plan | `plan:<id>` | An open phase (its open items as the body) or one open item (with its phase and siblings). |
| todo | `todo:<id>` | An open todo. |
| issue | `issue:<number>` | An open issue of the default folder's repository that carries the project's label (`factory` by default). |

Three ways to get a job:

1. **The user.** Run the queue, Run one item, a mark on a row, the Start menu's **Build with the factory** (`enqueue`). A key that already has an open job is left out.
2. **Marks.** `factory_marks` holds keys the user marked. At L2 and L3 the autopilot queues them.
3. **Labeled issues.** At L2 and L3 the autopilot also queues open issues whose provenance is `trusted`.

Plan items and todos are trusted. An issue is trusted only when the person who put the label on can write to the repository, or is one of `trustedBots`; and when its title or body was not edited after the label (the label vouches for the text as it was). The author's comments count only when written and left alone before the label; comments of people who can write always count. All of it reaches the stages as quoted data (`item.md`, each line after `> `). The engine reads labeled issues at most once a minute, and what it read of an issue for two; a change of the label or of the trusted bots (also `trust-bot`) makes it read them again at once, because what it kept was judged by the bots of its time. The autopilot reads an issue again just before it queues it and leaves it for a person when it is no longer trusted (edited after the label). An issue item carries the default folder, the one its repository was read from: it is built there, and a request that names another folder for it is refused (its comments and `Closes #n` would land on another issue).

A new job starts in `queued`, with the folder from the request, the item, or the default folder, and the base branch the folder sets (else `origin/HEAD`, which is asked of the remote when the branch it names is gone, else the checked out branch, else `main`). The autopilot works only inside the hours the user set, never past the daily cap, gives up on a key whose item is gone until the marks change, and does not bring back a job that was rejected or stopped. It stands on the autopilot consent, or on the typed merge consent at L3 (`autopilotConsent`), and reads the settings again before each job it queues: a person who pauses, lowers the level or takes the consent back while it reads the issues is obeyed.

## Concurrency and the machine room

Each tick (every 30 seconds, and at every change) the engine does, for each enabled project that is not paused: reconcile pull requests (at most every five minutes for a job), look for the reply on the issue of every job that waits for an answer (`engine-replies.ts`, at most once a minute for a job: the comments after the question, by people who can write to the repository, are the answer, and are not posted back), move stacked children, run the autopilot, read the quotas, read the machine, then (with the settings read again: a person may have paused or lowered the level meanwhile) start the steps of jobs in running stages and move queued jobs into free slots.

- **Slots.** `concurrency` is the number of jobs in running stages at once: 3 by default, up to `maxConcurrency` (8 by default, at most 32). The field warns above 3.
- **A step** is one stage of one job; at most one step runs for each job. When it ends, it asks for another tick, so a job goes from stage to stage without waiting for the clock. A restart finds jobs in running stages and starts their steps again; a builder resumes its conversation.
- **The machine room.** A new stage starts beside a running one only while the load of the last minute divided by the cores is at most `resources.maxLoadPerCpu` (0.9) and the free memory is at least `resources.minFreeMemoryMb` (1024). The first stage always starts, so a busy computer never stops the factory for good; the computer is one, so a stage that runs for another project counts as running. The load is read once a tick: several stages that start in the same tick on a calm computer are all admitted (the concurrency is what caps them). On macOS the free memory counts the free, inactive and speculative pages from `vm_stat` (the kernel's own number is far too low there); elsewhere it is `os.freemem()`. Windows has no load average (0): only memory holds a stage back. The state says `waitingFor: 'resources'`.
- **The daily cap.** `dailyJobs` (5 by default, at most 50) counts jobs that left the queue since local midnight, whoever queued them.
- **The code graph** of a worktree is capped by the concurrency too (below).

## Quota, the breaker and provider pauses

- **Claude Code's quota** (`quota.ts`). The usage endpoint of the project's Claude account is read once a minute for each account. No new agent stage starts when the 5-hour window is at least `quotaPausePercent` (80 by default) or the week is at 95%. When the endpoint fails or answers 429, the last good reading stands in for up to 15 minutes; with none the factory pauses, unless `runWithoutQuota` is set (fail closed). After a 429 the endpoint is left alone until its retry-after has passed. The gate and the merge need no quota.
- **The breaker** (`engine-breaker.ts`). Three jobs in a row that end in `needs-human` with the reason `error`, `gate`, `rounds` or `safety` pause the project (`paused: true`, kept across restarts) and notify. A job that reaches `pr-ready` or `merged` resets the count. The pause carries its reason (`pausedWhy` in the settings: the breaker's sentence, or "Paused by Stop all."), which the run bar shows beside the Paused chip; resuming forgets it. A question, a spec review or a conflict is not a failure.
- **The user's pause** and **Stop all**. Pause holds back new stages and queue moves. Stop all kills every stage that runs, moves those jobs to `stopped` and pauses the project. It touches only jobs in running stages: a queued job, a question, a ready pull request keep their place.
- **Provider pauses** (`engine-provider.ts`). A run that fails with a used-up quota or a login error pauses its provider, Claude Code included (`claude-errors.ts` reads the CLI's own result, its stream and its stderr, where a status code, `/login` or `billing` counts only as a word of its own and not inside a path or a stack trace: `quota` for a usage limit or an empty credit balance, `auth` for a missing or expired login, `rate` for a 429 of the API, `transient` for an overloaded or failing service, or for a model that gave no answer fitting the schema within its tries (`error_max_structured_output_retries`, shown as plain words); only a result the CLI marks as an error, never the model's own words). For OpenCode, which has no login, `auth` means a missing or refused OpenRouter key: the pause says "Check the OpenRouter key", not "Sign in again". The pause lasts 30 minutes (quota) or 10 (login), doubling each time it fails again, at most 6 hours; when the run says when a used-up limit ends (an epoch in the text, a rejected limit event of the stream, or a clock time such as "resets 3pm") or the project's Claude quota reading has the reset time of its window, the pause ends then instead (still at most 6 hours). `rate` and `transient` failures wait 60 and 20 seconds and are tried once more, the same for every provider. Codex and OpenCode have one login for the whole app, so one pause for all projects; Claude Code runs on the account of each project, so its pause (and the run bar's chip) holds that project only. Several stages that report the same outage together are one strike (a failure while a pause lasts changes nothing; only one after it ended doubles the next). Its jobs stay where they are and start again by themselves; nothing counts as a failed job, so the breaker does not hear of it. A Codex that is not signed in pauses Codex the same way, and a stage that starts with the app waits for the first probe of Codex instead of failing with "Checking Codex". A stage of that provider that succeeds, or any change of its consent, lifts the pause. The state's `providerPause` shows it, and the first pause notifies once.
- **Other providers' quotas** are read in the same tick, and only for providers the settings use (Codex: the ChatGPT account's windows, through the same gate; an API key has nothing to read. OpenCode: what is left on the OpenRouter key and the free requests of the day, and the limit a run reported).

## Providers

Each stage (intake, spec, build, review, approve; `review` stands for every reviewer) can run on Claude Code, Codex or, when the project offers it (`opencodeOffered`, off by default), OpenCode, with a model (`providers`, `providerModels`). A provider other than Claude Code is used only when the project consented to it; without the consent the stage runs on Claude Code on its own model (`stageProvider` in `agent-run.ts`). Taking a consent back puts its stages on Claude Code again and drops the models chosen for them (the same for Codex and OpenCode), kills the stages that run on that provider (they run again on Claude Code), and stops the second try that a rate limit would have made. A builder's conversation is never resumed on another provider.

All runners take an `AgentStageSpec` and give an `AgentStageResult` (`agent-stage.d.ts`), so the stages and the engine never ask who ran. `createAgentRunner` picks the runner; a provider the computer cannot run fails in plain words.

| | Claude Code | Codex | OpenCode |
|---|---|---|---|
| Stages | all five | all five | intake, spec, review, approve (judges only) |
| Needs the project's consent | no | yes (sends code to OpenAI) | yes (to the provider of the model) |
| Where it runs | wherever `claude` is | macOS only, `codex` 0.177 or newer, signed in | wherever `opencode` is found |
| Models | the four aliases (`haiku`, `sonnet`, `opus`, `fable`) | free text (blank: Codex's own default) | `openrouter/<id>` only |
| A judge may | Read, Grep, Glob, in its folder and the job folder; credential files denied | a read-only permission profile on those folders; `.env` denied; no network | read, glob, grep only; secret file patterns denied; the rules are in the agent layer of the config too (the user's own agent settings come later and would win over the top level), the run names the `build` agent, its config and data folders are in the run's scratch folder, so no global config, MCP server or plugin of the user and no snapshot is read or kept; the repository's own config is not loaded |
| A builder may | everything in its worktree; `git push`, `gh`, `git remote` denied | write in its worktree and the parts of the git folder a commit in a linked worktree needs; no network; it cannot read the logins of other tools in the home folder (`.ssh`, `.aws`, `.claude`, `.docker`, `.kube`, `.config/gcloud`, OpenCode's, `.git-credentials`...) or the app's own data folder (the database, the settings, the remote access and the tunnels: everything in it but `factory/`, where its worktree and the job folders are, and what the app adds to it later) | not offered: the settings drop it and the runner refuses it |
| Structured answer | `--json-schema`, checked again by the engine | an output schema; Codex does not check it, the engine does | JSON in the last message, checked by the engine; one repair round in the same session |
| Spending cap | `--max-budget-usd` | none: the budget setting is not enforced | the engine stops the run when the summed cost passes the budget |
| Cost | billed amount | tokens are read; no dollar cost is known (no price list is wired in), so the run is marked `costNotMeasured` and shows as "not measured" with its tokens, never as $0 | summed from the stream, always marked as an estimate |
| Quota | the 5-hour window (80% by default) and the week (95%) | ChatGPT login: its windows through the same gate; API key: nothing to read, only an error pauses it | the OpenRouter key's limit and free requests, and limits a run reports |
| Stops on a quota or login error | the provider is paused (until the reset time when the CLI or the quota reading has it) | the provider is paused | the provider is paused |
| Code graph | yes, through the graph server, bound to the job's graph (a judge of an issue gets none) | no | no |
| Time limits | judge 20 minutes, builder 60 | same | same |

Known limits:

- Codex runs stages on macOS only: its sandbox was tried there and nowhere else (`codexMissing` in `preflight-probes.ts`). Its dollar cost is not measured (a run says `costNotMeasured`, with its tokens: the runs table, the job's total and the card say "not measured", and a job that also has measured runs says "$1.20 + not measured"; `costUsd` is 0 only as a placeholder and is never shown as a measured $0, on the phone too), and its runs ignore the budget setting, which says so beside the budgets.
- OpenCode runs judges only, and only on OpenRouter models. Its builder is not done. The OpenRouter key is never sent back.
- Claude Code's kinds of failure are read from the CLI's words (`claude-errors.ts`), which are not a stable interface: a text it does not know is no kind, and the job fails as before (and the breaker counts it). Its quota is also read before each stage.
- Only Claude Code sessions open in a terminal from a job.
- OpenCode is experimental and **off by default**: the project setting `opencodeOffered` (the checkbox *Offer OpenCode (experimental)* in the Providers section, the engine action `opencode-offered`) turns it on. While no project offers it the app starts no `opencode` process (not even `--version`), reads no key, asks OpenRouter for nothing (no model list, no quota) and the interface shows nothing of OpenCode but the checkbox: no entry in a stage's provider list, no key field, no model picker. Settings that name OpenCode without the offer are normalized to Claude Code (`normalizeFactorySettings` drops the stages, models and consent), and the consent cannot be given before the offer. Turning the offer off takes the consent back through the same path as revoking it (`providerConsent(..., false)`: its stages go to Claude Code, the ones running are killed, the provider's pause is lifted), then removes the flag. A settings patch cannot write the flag (`OWN_KEYS`); it is turned on with the `opencode-offered` op, which the phone sends too. The service in `app/factory-opencode.ts` takes `offered()` (any project offers it) and answers nothing while it is false.

**Adding a provider.**

1. Add its id to `StageProvider`, its row to `shared/src/factory-capabilities.ts` (`resume`, `canCommit`, `graph`, `readOnlyJudge`: the engine, the stage runner and `normalizeProviders` read it, never a provider's name), and to the lists in `src/common/factory/settings.ts` (`PROVIDERS`, `CONSENT_PROVIDERS`), to `PROVIDER_NAMES` in `agent-run.ts`, and to the phone's `FactoryProviderDto`.
2. Write its runner in `src/main/factory/<name>-runner.ts` with `<name>-args.ts` (the command and environment: a judge read-only, a builder confined to its worktree and unable to push, the key only in the environment of the run) and `<name>-events.ts` (read the stream; classify a failure as `quota`, `rate`, `auth`, `transient`, `timeout` or `other`; add up tokens and cost). Check the answer against the stage's schema yourself if the provider does not. Say `onSession` as soon as a conversation exists.
3. Put the runner in `createAgentRunner` in `app/factory-wiring.ts` (`agentRunnerOf`), its quota source in `createQuotaSources` (`readersOf`; none means "never pauses by itself"), and what the computer has of it in `providerStatusOf`.
4. A consent: `providerConsent` and `providerProblem` in `engine-settings.ts`, the parsers in `ipc.ts`, and the phone's checks in `remote-factory-checks.ts`.
5. The settings: `ProviderSection`, `provider-text.ts`, `provider-choice.ts`, `ModelPicker` in `views/factory`.
6. Tests: the arguments, the events, the runner on a fake shell, the quota, the wiring. Every new file at 100%.

## The code graph of the stages

When the folder is indexed by the Node Knowledge tab, the stages of Claude Code can search its graph (codebase-memory-mcp, CBM) instead of reading files at random (`graph.ts`).

- By default a job's runs read the graph of the **main folder**. It shows the code before the job's change, so the prompt says to read the files of the worktree for what the job changes. When the base branch has a newer commit than the graph, the prompt says it is stale.
- A folder may ask (`worktreeGraph`) for a graph of **each job's worktree**: made after the worktree's setup, named after the folder's graph and the job, deleted with the worktree. It needs free disk space of twice the main graph (512 MiB is assumed for an unindexed folder) and never more live worktree graphs than the concurrency. A failure is logged and the job goes on without it; a job stopped or rejected while CBM indexes ends the wait at the next look (one second), and the graph that CBM made meanwhile is forgotten.
- **A run reaches only its job's graph, and our code enforces it** (`graph-server.ts`, `graph-tools.ts`). CBM's tools take the project they read as a free argument and nothing in CBM limits it, so a run is not given CBM: the app's main process serves a small MCP server on the loopback (`http://127.0.0.1:<port>/mcp`, the Host, Origin, body-size and refusal checks of Axiboard's own MCP server), and the run's configuration (`--strict-mcp-config --mcp-config`, under CBM's usual server name, so the tools are `mcp__codebase-memory-mcp__*`) names only that server. Each run gets a token of its own (32 random bytes, kept in memory as a hash, bound to one graph); the server asks the app's own CBM session with `project` always set to that graph, whatever the call says. A call that names a project is refused, and so is any argument that is not on the tool's list (`graph-tools.ts` is an allowlist: a newer CBM's new arguments reach nobody), any value of the wrong type or size, any path or glob that leaves the repository (absolute, `~`, a drive, `..`), `trace_path` in the modes that leave the graph (`cross_service`, `topology`, `deploy`, `run`), and an edge or a Cypher query that names a link to another folder (`CROSS_*`, or the `target_project`, `target_function` and `target_file` properties that CBM stores on an edge of any type); an answer of `query_graph` that holds one of those properties (a query that returns a whole edge) is replaced by a short refusal. Offered: `search_graph`, `trace_path`, `get_architecture`, `get_file_outline`, `check_index_coverage`, `get_code_snippet`, `search_code`, `query_graph` (CBM's Cypher is read-only and runs on that one project's database) and `get_graph_schema`. Never offered: `index_repository`, `delete_project`, `manage_adr`, `ingest_traces` (nothing writes, and nothing indexes a worktree but `graph.ts`), `list_projects`, `compare_graphs`, `detect_changes`, `index_status`. Checked with CBM 0.13 and two throwaway graphs: with `project` set, no tool finds a symbol, a file or a row of the other graph. CBM answers a project that is not there (a graph deleted during the run) with the list of every project it has (`available_projects`): the server never passes such an answer on.
- **The token is in the run's environment, never in an argument** (`ps` shows arguments to every user of the computer): the header of the configuration says `Bearer ${AXIBOARD_GRAPH_TOKEN}`, which the CLI expands (checked with claude 2.1.353, in `--mcp-config` given as a string). `stage-run.ts` asks for the token when the run starts and revokes it when the run ends, fails or is stopped (the engine's kill revokes it first, and the calls in progress are dropped); the token dies with the app too. A builder's shell inherits the variable, which only reads its own graph. There is no file with the token to delete.
- **Limits.** A call has 40 seconds (CBM's session answers one request at a time, so a slow CBM cannot hold a stage longer), at most four calls are in progress at once, an answer is cut at 60000 characters and asked for at most 8000 tokens, and a list of tools that CBM does not give leaves the run with none. Nothing of a request or an answer is logged, only the name of the tool and the kind of a failure of CBM. A computer where the server cannot listen, a CBM that is not installed, a folder without a graph and Windows give a run no server at all (`--strict-mcp-config` and nothing else). This also keeps CBM's own auto-index from leaving graphs of worktrees behind.
- **Judges of an issue get no graph.** An issue is text written by anyone, which can end in a public pull request; even a graph confined to the job's own repository returns its source text and paths, which a judge that was talked into it could carry into its answer. So the judges (intake, spec, reviewers, approver) of a job whose item comes from an issue are given no graph: no token, no server in the run (`graphWithheld` in `stage-run.ts`), and a prompt that says to use Read, Grep and Glob. Items of the plan and the todos are written by the user and keep the graph for their judges, with every tool above. The builder never reads the item, only the spec, and keeps the graph of its folder or worktree. The worktree graph of a folder is still made for issue jobs, for the builder.
- A graph of a worktree that is gone is deleted when the engine removes the worktree, and a sweep at start-up deletes the ones an earlier run left. Nothing outside the worktrees folder is touched.
- No graph on Windows, without CBM installed, or for a folder CBM has not indexed: the prompt says so and the agent uses Read, Grep and Glob. A run on Codex or OpenCode is told to use its own file tools.

## How to test it

Run what changed, never the whole suite with coverage (see AGENTS.md).

```bash
node testing/run-node-tests.mjs test/factory-engine.test.js   # one node:test file
npx vitest run src/renderer/views/factory                      # the Factory tab
```

- **Fakes.** The engine takes every outside thing as a dependency (`EngineDeps`), so the tests run it on fakes: `testing/factory-engine-rig.js` has the real store (in memory) and the real transitions with a fake of the stage runner, git, GitHub, gate, quota, preflight, files and clock; the tests drive it with `tick()` and read the store. `testing/factory-wiring-rig.js` does the same for `factory-wiring.ts` with scripted git, gh, usage endpoint and shell, and the real engine, stage runner and job files. `testing/factory-shell.js` fakes the login shell of the check and setup commands, including its startup banner. `test/factory-*.test.js` has a file for each module of the engine; `test/remote-factory*.test.js` covers the phone: the checks of every field, the methods on a fake engine, `remote-factory-engine.test.js` the same calls on the real engine of the wiring rig (the engine's own refusals reach the phone in its words), `remote-factory-secrets.test.js` that the OpenRouter key and a typed name are in no answer, error or log line, and `remote-factory-capabilities.test.js` what the hello tells a phone this computer can do (`testing/remote-phone-rig.js` is a paired phone over a real socket).
- **The renderer.** `src/renderer/views/factory/*.test.tsx` (vitest and jsdom), with the fake `window.api` and jobs of `factory.scenarios.ts`, `panels.scenarios.ts` and `provider.scenarios.ts`. The phone's part is under `companion/src/factory/__tests__`.
- **Real tests, opt-in.** `AXIBOARD_TEST_CODEX=1 node testing/run-node-tests.mjs test/factory-codex-real.test.js` runs the real `codex` against a fake of the OpenAI API (`testing/codex-mock-server.mjs`): what the arguments of a judge and a builder do in Codex's sandbox, a signed commit in a linked worktree (which the test puts in a data folder of its own, beside a database, settings, remote access and tunnels that the builder must not read or write), a resume, a push that cannot leave. It needs macOS, spends nothing, and never reads the user's login. `AXIBOARD_TEST_CBM=1` runs the Node Knowledge service (which the code graph stands on) against the real CBM; `test/opencode-real.test.js` is for the app's OpenCode client, not for the factory's runner. `AXIBOARD_TEST_OPENCODE=1 node testing/run-node-tests.mjs test/factory-opencode-real.test.js` runs `opencode debug agents` with the factory's own configuration against a hostile global config in a home folder made for the test, and checks that the judge has no shell and no edit; no model is called. There is no test that runs a real model of Claude Code or OpenCode: a real run costs money.
- **Never** point a test at the real data folder, set `CBM_CACHE_DIR`, or read a login file.

## What it never does

- It never lets an agent move a job, push, open or merge a pull request. The engine does, and only on the job's own branch.
- It never merges without the typed consent, 10 merged jobs, a base branch that requires pull requests, a clean second run of the checks on the latest base, an uncut diff, and no mandatory escalation. It never merges Axiboard's own repository, a folder with no GitHub remote, or a job stacked on an open parent.
- It never lets a branch change the files that judge it (the check configuration, hooks, baselines, agent settings), nor the scripts of a `package.json`.
- It never gives a builder the text of an issue or a todo to follow: the builder is told to work from the spec. Judges read it as quoted data.
- It never starts work by itself without the autopilot consent, outside the hours the user set, past the daily cap, or when the quota cannot be read (unless the user allowed it).
- It never sends a project's code to Codex or OpenCode without that project's consent, never shows or sends back the OpenRouter key, and never reads another program's login.
- It never publishes the output of a command, a path of this computer, or a word that says an assistant wrote something.
- It never touches the user's repositories outside `job/<id>` branches and their worktrees, never removes what it did not create, and never keeps a graph or a worktree of a job that is over.
- It never decides for the user when a rule says a person must: a consent, the project's typed name for merging alone and the step up to L3 are the user's, from the tab or from a paired phone; an agent, an issue or a bot cannot give one.
