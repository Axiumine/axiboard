# Quality gates

Where each check runs, and why there. Two people work on `main`, and neither waits for a machine to merge: the hooks run what takes **about a minute** on a laptop, a pull request of ours waits for nothing, and **every check and test runs when a version is tagged** (`vX.Y.Z`). The checks run one after the other and the first that fails stops the release there: no later check starts, and nothing is built ([The order of a release](#the-order-of-a-release)).

So `main` can hold something a gate will stop. `npm run check` (the static checks and the tests) and the **Integration suite** workflow, started by hand from the Actions tab (the same, with coverage, type coverage and the npm audit, as CI measures them), say it before the tag. When a gate stops a release, the fix goes into `main` and the next version is tagged: a tag never moves.

The release never trusts the hooks: a hook can be skipped (`git push --no-verify` exists, even if AGENTS.md forbids it), so every check a hook runs is run again for the tag.

ESLint on the whole tree and the tests with coverage can load a computer for minutes, more so with several pushes at once. With `AXIBOARD_SKIP_SLOW_CHECKS=1` in the environment the pre-push hook leaves them out (the lint of `companion/` and the coverage gate too), says so, and runs its other checks. The staged files were linted at each commit, and the release runs everything whatever the variable says: a test that breaks is then found at the tag, or by `npm run check`. It is the only way to skip a check of a hook: `--no-verify` stays forbidden.

## The pipeline

| Stage | Check | Tool | Gate |
|---|---|---|---|
| pre-commit | secrets in the staged files | secretlint | zero findings |
| pre-commit | lint of the staged files | ESLint (`eslint.config.mjs`) | zero findings outside `eslint-suppressions.json` |
| pre-commit | licence header of the staged files | `scripts/hooks.ts` | every first-party file |
| pre-commit | file, function, class, params, nesting caps | `scripts/check-code-caps.ts` | ratchet, `.code-caps-baseline.json` |
| pre-commit | shell scripts and workflows, when staged and installed | shellcheck, actionlint | zero findings |
| commit-msg | message format | `.githooks/commit-msg` | as before |
| pre-commit, pre-push | a Node that `engines.node` accepts, found without a version manager: the PATH, then nvm, fnm, Volta, asdf, mise, nodenv, n and Homebrew | `.githooks/use-node`, `scripts/check-node.mjs` | the first one that fits goes first on the PATH; none found changes nothing |
| pre-push | the Node of `engines.node` (Node 24) | `scripts/hooks.ts`, `scripts/check-node.mjs` | stops before any check |
| pre-push | typecheck | `tsc` over every tsconfig | zero errors |
| pre-push | `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes` | `scripts/check-strict-types.ts` | ratchet, `.strict-types-baseline.json` |
| pre-push, unless `AXIBOARD_SKIP_SLOW_CHECKS=1` | lint of the whole tree | ESLint | zero findings outside `eslint-suppressions.json` |
| pre-push | unused files, exports, types, dependencies | Knip via `scripts/check-knip.ts` | ratchet, `.knip-baseline.json` |
| pre-push | unused locals, private members and imports | `noUnusedLocals` in `tsconfig.base.json` (typecheck), and ESLint `no-unused-vars` | none: no new one |
| pre-push | import rules and cycles | dependency-cruiser (`.dependency-cruiser.cjs`) | zero new, `.dependency-cruiser-known-violations.json` |
| pre-push | code caps, secrets of the whole tree | as above | as above |
| pre-commit | lint of the staged files of `companion/` | its own ESLint (`companion/eslint.config.js`), when its packages are installed | zero findings |
| pre-push | typecheck and lint of `companion/`, when it or `shared/` changed and its packages are installed | `scripts/check-companion.ts` | zero errors, zero findings |
| by hand: `npm run check` | everything the pre-push hook runs: the static checks, `companion/`'s too, the tests with coverage and the coverage gate | `scripts/hooks.ts`, `npm run test:coverage` (node:test with V8 coverage, reported by c8; vitest), Jest in `companion/` | all pass |
| release tag; by hand (`integration`); a pull request from outside (`fast`) | everything `npm run check` runs, plus the workflows | `.github/actions/checks`, actionlint | as above |
| the same | `companion/`: typecheck, lint, tests, known vulnerabilities, registry signatures | `.github/actions/companion-checks` | all pass; high and above; every signature valid |
| the same | one version in the seven files that carry it | `scripts/version.mjs --check` | all the same |
| the same | coverage per file | c8 and `@vitest/coverage-v8`, `scripts/check-coverage.ts` | new file 100%, no file with more uncovered lines, branches or functions than before, `.coverage-baseline.json` (when it lists no file, every file at 100%) |
| release tag | coverage per file, strict | `scripts/check-coverage.ts --strict` (`npm run coverage:strict`) | every file at 100% lines, branches and functions, whatever `.coverage-baseline.json` still lists |
| the same | type coverage per tsconfig | type-coverage `--strict`, `scripts/check-type-coverage.ts` (each project in a process with a 4 GB heap: the renderer's takes more than the 2 GB default of a computer with 8 GB) | no project below its floor, `.type-coverage-baseline.json` |
| release tag; a pull request from outside | CodeQL (also weekly on `main`), dependency review (a release: since the previous one) | `codeql.yml`, `dependency-review.yml` | the analysis runs; no new dependency of high severity or with a denied licence |
| release tag | known vulnerabilities, registry signatures | `npm audit --omit=dev`, `npm audit signatures` | high and above; every signature valid |
| release tag | security patterns | Semgrep (`npm run semgrep`, `.semgrepignore`) | no finding new since the previous release tag |
| release tag | JetBrains inspections | Qodana (`npm run qodana`, `qodana.yaml`) | `failureConditions` of `qodana.yaml`: zero problems of any severity and 100% total coverage; no baseline (`.qodana-baseline.sarif.json` is empty on purpose); left out, with a warning, while there is no `QODANA_TOKEN` |
| release tag | mutation score of the renderer | StrykerJS (`npm run test:mutation`, `stryker.config.mjs`) | `thresholds.break` (76) |
| release tag | the packed Linux app, end to end: smoke, memory leaks, visual snapshots | Playwright (`npm run test:e2e`, `playwright.config.ts`) | all pass |
| release tag | the five Apple signing secrets of the `macos-signing` environment | `scripts/apple-signing.sh check` (the `signing` job, first after the tag) | all five are there |
| release tag | the Mac apps, the dmg and the apps in the zips | `scripts/check-mac-release.sh`: `codesign --verify --deep --strict`, `spctl -a -vv`, `xcrun stapler validate`, the team, the hardened runtime, the designated requirement | signed by the team, notarized, stapled |

A pull request from outside is a fork's or Dependabot's: it runs the suites of the apps it reaches (`.github/actions/scope`).

`companion/` (Axiboard Mobile and Axiboard Remote) joined the repository after these gates. The caps, the strict options, Knip, dependency-cruiser, the coverage, Semgrep and Qodana do not hold it yet; secrets, licence headers, CodeQL and the dependency review do, as for the rest.

## The order of a release

`release.yml` is a chain: each job needs the one before it, so a failure skips everything that follows. The times are those of v1.16.1.

| Step | Job | Time |
|---|---|---|
| 1 | `tag`: the tag is on `main` and is the version the files carry | seconds |
| 2 | `signing`: the Apple secrets of the Mac builds are all there | seconds |
| 3 | `qodana` | 16 min |
| 4 | `dependency-review` | seconds |
| 5 | `semgrep` | seconds |
| 6 | `codeql` | 3 min |
| 7 | `companion` | 2 min |
| 8 | `check` | 10 min |
| 9 | `mutation` | 2 h 6 min |
| 10 | the builds, side by side, with the end-to-end tests of the Linux app; the Mac's are signed, sent to Apple and checked, and wait for its answer | 18 min, plus the notarization |
| 11 | the draft release | |

Qodana is the first of the gates because it is the strictest one (the two quick checks before it only read secrets and the tag), mutation testing last because it is the longest. Side by side, the gates would go on for hours after one had failed. A new gate goes in the chain, before `mutation`. When a job failed for a reason that is not in the code (a runner, the network), **Re-run failed jobs** starts again from it and keeps the ones that passed.

## Ratchets: 100% as the target, never less than today

The code was not written against these gates, so most of them start from a baseline of what was there the day they came, and only ever tighten:

- **New code meets the target.** A new file must be at 100% coverage, have no cap violation, no strict-option error, no Knip finding, no lint finding.
- **Old code may not get worse.** A file in a baseline may not grow its count or drop below its floor.
- **Improvements are locked in.** When a number gets better, the gate says so; run the update and commit the smaller baseline with the change:

| Baseline | Update |
|---|---|
| `.code-caps-baseline.json` | `npm run code-caps -- --update-baseline` |
| `.strict-types-baseline.json` | `npm run typecheck:strict -- --update-baseline` |
| `.knip-baseline.json` | `npm run knip -- --update-baseline` |
| `eslint-suppressions.json` | `npm run lint:prune` (ESLint fails until a fixed finding is pruned) |
| `.dependency-cruiser-known-violations.json` | `npm run deps:baseline`, only after fixing a cycle: it also records new ones |
| `.coverage-baseline.json` | `npm run coverage:check -- --update-baseline`, after two runs of the coverage with an empty home (below) that agree, on Linux |
| `.type-coverage-baseline.json` | `npm run type-coverage -- --update-baseline` |

No update ever adds a finding: the count gates refuse to update while something is new or grown. A baseline is never raised by hand to make a change pass.

The target is 100% of every file, and the baseline is the debt that is left: `.coverage-baseline.json` lists each file below 100% with what it leaves uncovered, may only shrink, and when it lists no file the hook and the pull request CI are strict by themselves. The release is strict now: its check job runs `npm run coverage:strict`, which reads no baseline, so a tag fails while any file is below 100%. Two things are not counted against a file, because they are not its code: the line esbuild adds to every module tsx loads (`0&&(module.exports={...})`, blanked by `testing/blank-export-annotation.cjs` before the module is compiled) and esbuild's helpers at the top of such a module (their branches at line 1, taken off a file that ran by `scripts/check-coverage.ts`). A test that runs esbuild's output of a TypeScript file in a `vm` context gives the script a name of its own (`test/shared-golden.test.js` adds `#shared-golden`): under the file's name, V8's coverage of code with no source map is laid over the lines of the TypeScript, which counted lines as covered that no test ran and made the numbers depend on the order of the processes.

The node suite is measured in three steps (`npm run test:coverage`), and each keeps what the runner's memory can hold: the suite is about 2,500 processes, and V8 writes the coverage of each one as a raw file, 3.1 GB together (measured on Linux arm64, Node 24, on 2026-12-19).

1. `scripts/run-v8-coverage.mjs` runs the suite with `NODE_V8_COVERAGE` set to `coverage/node/tmp`, as `c8 <command>` would, but makes no report. c8's own report after the run was written over by the next step's and loaded every raw file at once: it ran the v1.18.0 release out of memory (Node's 4 GB heap, exit 134) after all 9,858 tests had passed.
2. `scripts/dedupe-v8-coverage.mjs` works on one raw file at a time. It takes out the scripts of Node itself (`node:...`) and of `node_modules`, about three quarters of the data and none of it a file of this repository, and then the other forms of a file (see its header). The raw files go from 3.1 GB to 0.9 GB.
3. `c8 report` makes the reports (`.c8rc.json`) from what is left.

Measured once, earlier and not repeated since, on Linux with Node 24 and a 4 GB heap, the largest process of the step: c8's report 4.3 GB of memory and out of memory before, 1.9 GB after; the dedupe 4.7 GB before (it parsed every raw file into one array, and could not have run either) and 0.5 GB after. The report now takes less than the biggest test process (3 GB), and the suite can about double before it is short of a 4 GB heap again. Under V8's coverage every jsdom window a golden scenario opens stays in memory until its process ends (about 75 MB each for that page: the coverage keeps what it saw of every function), so one process with the 32 scenarios of the Session Overview's panel ran out of Node's default heap: they are four files (`test/overview-panel-golden-N.test.js`, shared in `testing/golden/r18a/panel-suite.js`), and the chain runs to its end at Node's default heap of a computer with 8 GB (2.2 GB). A new kind of script that every process reports and no file of ours can be (Node's own, packages) goes into `isForeign` in the dedupe script. `c8 report --merge-async` would load one file at a time, but it merges the ranges step by step and counts 52 branches more than the merge of all at once: the numbers of the gate must not move with the way they are measured, so it is not used.

Coverage counts what is uncovered (lines, branches, functions of each file), not a percentage: V8 counts some branches only when the code around them ran in a given way, so a file's total moves a little between two runs of the same code while what is uncovered does not.

The gate runs in CI, on a runner whose home folder is empty, so a test must reach the same code on every computer: it never relies on what is in the real home folder (`~/.claude`, `~/.codex`, `~/.local/share/opencode`) or on two writes landing in the same clock tick. It sets `HOME`, `CODEX_HOME` or `XDG_DATA_HOME` to a folder of its own, or replaces what the clock or `fs.statSync` reports. To see what CI sees, run the coverage with an empty home: `env -i PATH="$PATH" HOME="$(mktemp -d)" CI=true npm run test:coverage`, then `npm run coverage:check`. When the gate fails in CI, the run keeps the summaries and the uncovered lines of each file (`coverage-final.json`) as the `coverage-reports` artifact.

A failure on a file the change did not touch is a test that reaches some code only by timing or because of the computer it runs on. Find the line in `coverage-final.json`, make the test that should reach it do so every time, and lower the baseline when the coverage agrees. Never raise the count of that file.

`scripts/check-strict-types.ts` counts an error once, by file, line, column and code, however many projects compile its file: a type import that brings a file into one project more adds no error to the code.

When `.strict-types-baseline.json` is empty, its two options move into `tsconfig.base.json` and `scripts/check-strict-types.ts` goes.

## What was considered and left out

| Tool | Why not |
|---|---|
| Node 26 and Yarn 4 with Corepack | The app runs on the Node 24 of Electron 43, and the database tests run under Electron as Node: the tooling stays on the same Node (`engines`, `.nvmrc`). Node 25 and later no longer ship Corepack, and Yarn would change the lockfile, CI, Dependabot and the docs for nothing two people need. |
| Biome (format) | The code was never formatted by a tool: Biome would rewrite about 1,300 files in one commit, through every open branch. A formatter is a team decision to take on its own. |
| Biome (lint), `noExcessiveCognitiveComplexity` | ESLint already gates the same ground with type information; `sonarjs/cognitive-complexity` is the cognitive-complexity signal. Two linters report the same line twice. |
| FTA | A fourth complexity signal next to `complexity` (10), `sonarjs/cognitive-complexity` and the code caps, with no baseline: it would fail on today's code or need a cap set to today's worst file. |
| `noPropertyAccessFromIndexSignature` | Style only (`obj['x']` instead of `obj.x`), 5,090 edits, and it finds no bug that `noUncheckedIndexedAccess` does not. |
| eslint-plugin-security's `detect-object-injection`, `detect-non-literal-fs-filename` | A desktop app reads the paths and keys its user picks: these flag nearly every such line. The rest of the plugin is on. |
| trivy | Its three scanners repeat what is there: vulnerabilities (Dependabot, dependency review, `npm audit`), secrets (secretlint, GitHub secret scanning), misconfiguration (no Dockerfile or infrastructure code here). |
| memlab as a dependency | Every memlab package pulls the whole of puppeteer, which downloads a Chrome at each `npm ci`. The leak gate counts DOM nodes, listeners and heap through the DevTools protocol instead (`e2e/leaks.spec.ts`), and saves the heap snapshots memlab reads when it fails: `npx memlab find-leaks` runs it when needed. `vitest --logHeapUsage`, `--heap-prof` and `--cpu-prof` are for investigating, not gates. |
| `c8 report --merge-async` | It reads the raw coverage one file at a time, but merges the ranges of each step into the sum so far and finds 52 branches more than the merge of all at once (59,459 against 59,407 on the same raw files): `.coverage-baseline.json` and the strict gate count branches. Pruning the raw files (above) brings the plain merge to 1.9 GB. |
| Vitest `coverage.thresholds: { 100: true }` | It holds every file at 100% today, and the code is at about 65%. `scripts/check-coverage.ts` holds new files at 100% and the rest at their uncovered counts. |
| A Stryker run of the node:test suite | Stryker has no node:test runner: its command runner would run the whole suite for every mutant. Mutation testing covers the vitest part. |

Snapshot testing needs no new tool: vitest's `toMatchSnapshot` and `toMatchInlineSnapshot` and the golden harness (`testing/golden/`) are there.

## Qodana

- **The token.** `npm run qodana` reads `QODANA_TOKEN` from Infisical first, then from the repository's `.env`, then from the environment. Infisical is used when its settings are present (in the shell or in `.env`), and the token is read in the folder `/main` of the Axiboard project there (`INFISICAL_SECRET_PATH` names another): when they are present but the token cannot be had, the scan stops with the cause rather than falling back. `scripts/qodana-token.mjs` has the details. The release workflow reads it from Infisical too, from the root folder `/` of the environment `INFISICAL_ENVIRONMENT` names, never from a GitHub secret: the Qodana job logs in with GitHub's OIDC token as an Infisical machine identity (OIDC Auth, issuer `https://token.actions.githubusercontent.com`, subject `repo:Axiumine@286713559/axiboard@1491868530:ref:refs/tags/v*`, GitHub's immutable form with the ids of the owner and of the repository, audience `https://github.com/Axiumine`, read access to the Axiboard project), named by the secret `INFISICAL_URL` and the variables `INFISICAL_IDENTITY_ID`, `INFISICAL_PROJECT_ID` and `INFISICAL_ENVIRONMENT` (and the secret `INFISICAL_CA_CERTS`, the CA certificate itself in PEM, when Infisical's certificate is from an own CA), of the organisation or of the repository. Every self-hosted runner the job can land on must reach Infisical. While they are not all set, the scan is left out with a warning (in the run and in its summary) and the release goes on, held by the other gates.
- **The CLI.** A local run needs Docker and the Qodana CLI of the same release as the image in `qodana.yaml` (2026.3); an older CLI refuses the image.
- **Zero and 100%.** `failureConditions` holds every severity at 0 (`any`, `critical`, `high`, `moderate`, `low`, `info`) and `testCoverageThresholds` at 100 (`total`, and `fresh` where Qodana runs in pull-request mode). Nothing is tolerated: the first scan (2026-12-15) found 1,474 problems, and they were fixed or left out in `qodana.yaml` with a reason each.
- **The empty baseline.** `.qodana-baseline.sarif.json` is a report with no results, and the release job and `npm run qodana` both pass it as `--baseline`. That is what keeps every finding NEW: without a baseline of its own, Qodana uses the one of the project in Qodana Cloud, which tolerates whatever that report held. Never put findings in it.
- **Coverage for Qodana.** Qodana reads `coverage/lcov.info`. `npm run test:coverage` writes one lcov report per suite (`coverage/node`, `coverage/vitest`) and `npm run coverage:lcov` (`scripts/merge-lcov.mjs`) merges them: a file in both is covered where either covers it. The release job measures before it reads the token (the install and the tests must not see `QODANA_TOKEN`); `npm run qodana` copies the report into its scan copy, since git ignores `coverage/`, and warns when there is none.
- **ESLint.** Qodana's own ESLint inspection is off (`qodana.yaml`): it runs our ESLint config without `eslint-suppressions.json`, so it reported all 12,806 findings that the ESLint gate tolerates.

## End-to-end tests

`e2e/smoke.spec.ts` starts the real app and checks that it draws its shell, switches its sidebar tabs, opens the global settings and the Task Manager, quits with code 0 and starts again on the same data folder. Every test fails on an uncaught error or a console error in any window. Each launch gets a home, a data folder and XDG folders of its own, and a `PATH` of the system folders only, so nothing of the computer's (an agent CLI, a CBM binary) takes part.

- On the built app: `npm run bundle`, then `npm run test:e2e`. A Linux machine without a display: `xvfb-run -a npm run test:e2e`.
- On a packed app: `AXIBOARD_E2E_EXECUTABLE=dist/linux-unpacked/axiboard npm run test:e2e`. The release workflow runs it on the Linux app it packs.
- About 5 seconds for the six tests. The Stats tab is left out: it starts `claude`.

`e2e/leaks.spec.ts` opens and closes the Task Manager, the global settings and the sidebar tabs 12 times after 3 rounds of warm-up. After a forced garbage collection the window may keep at most 150 DOM nodes, 20 event listeners and 3 MB of heap more than before the 12 rounds; a screen that keeps what it drew grows by its whole size each round. When it fails, the test's output folder (`reports/e2e/results`, kept by the release as the `e2e-report` artifact) has three heap snapshots, and `npx memlab find-leaks --baseline baseline.heapsnapshot --target target.heapsnapshot --final final.heapsnapshot` tells what holds the leaked objects. Its first run found the global settings keeping every earlier settings page: the update-status listener, the Prompt Improver listener and the donation box's React root were never let go.

`e2e/visual.spec.ts` compares the sessions screen, the projects tab and two panes of the global settings with their pictures in `e2e/visual.spec.ts-snapshots/` (the status bar masked: its clock moves). Text is drawn with the computer's fonts, so the pictures hold on one machine only: the tests run where `AXIBOARD_VISUAL=1`, which the release sets on its Linux runner (GitHub's `ubuntu-24.04`). The pictures are made on that same runner by the **Visual baselines** workflow (Actions tab, `workflow_dispatch`): put the files of its `visual-baselines` artifact in `e2e/visual.spec.ts-snapshots/` and commit them. Run it again when a screen changes on purpose. A screen with no picture is skipped, with the reason.

## Mutation testing

`npm run test:mutation` (StrykerJS with its vitest runner) changes the renderer's code one mutant at a time and fails when the vitest suite misses more than `thresholds.break` allows.

- **Scope.** The whole renderer is about 100,000 mutants. `mutate` lists the folders the vitest suite covers best: `ui`, `state`, `theme`, `views/knowledge` and `views/worktrees` (about 11,000 mutants), then the views at 95% line coverage or more: `new-project`, `schedules`, `stopped-session`, `stats`, `plans`, `session-config-form`, `donate`, `dialogs` and `transcript` (about 5,000 more). Widen it one folder at a time and time the run.
- **Score.** 76.76% when the gate came, 81.84% for the views added after; `break` is 76. Raise it when the score of a full run rises, never lower it.
- **Time.** A cold run takes about two hours on the self-hosted runner (16,000 mutants at v1.10.0); the job may take four. `reports/stryker-incremental.json` keeps the results in the Actions cache, so a run reruns only the mutants of code that changed (about 2 minutes with nothing changed); but a run from a tag restores only the cache of its own tag and of `main`, so each release runs cold until a run on `main` (Release, from the Actions tab) keeps one there.
- **No TypeScript checker.** Its planning step grows faster than the number of mutants. Mutants that do not compile run like any other.
- The node:test suite has no Stryker runner: the main process, the workers, the preload, `shared/` and the scripts are not mutation tested.

## Semgrep

`npm run semgrep` scans what changed since the previous release tag (`--baseline-commit`), with a local semgrep or the `semgrep/semgrep` image pinned by digest. A finding that is new fails; one that is not a problem is accepted in the code with `// nosemgrep: <rule id> -- why`, so a review sees it. A rule update in the registry cannot fail a release on code nobody touched.
