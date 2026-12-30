# Quality gates

Where each check runs, and why there. Two people work on `main`, and neither waits for a machine to merge: the pre-commit hook takes seconds, the pre-push hook runs the static checks and then both test suites with coverage, side by side (minutes), a pull request of ours waits for nothing, and **every check and test runs when a version is tagged** (`vX.Y.Z`). The checks run one after the other and the first that fails stops the release there: no later check starts, and nothing is built ([The order of a release](#the-order-of-a-release)).

So `main` can hold something a gate will stop. `npm run check` (the static checks and the tests) and the **Integration suite** workflow, started by hand from the Actions tab (the same, with coverage, type coverage and the npm audit, as CI measures them), say it before the tag. The suite's jobs run one after the other, as a release's gates do: `companion/`, `server/`, the checks, then the mutation testing that was asked for, and a job that fails stops the rest; beside them, Axiboard Server is packed and started for x64 and arm64, as the release does, and the release's dependency review, Semgrep and CodeQL run. Only Qodana is left for the tag. When a gate stops a release, the fix goes into `main` and the next version is tagged: a tag never moves.

The release never trusts the hooks: a hook can be skipped (`git push --no-verify` exists, even if AGENTS.md forbids it), so every check a hook runs is run again for the tag.

ESLint on the whole tree and the tests with coverage can load a computer for minutes, more so with several pushes at once. With `AXIBOARD_SKIP_SLOW_CHECKS=1` in the environment the pre-push hook leaves them out (the lint of `companion/`, the lint and tests of `server/` and the coverage gate too), says so, and runs its other checks. The staged files were linted at each commit, and the release runs everything whatever the variable says: a test that breaks is then found at the tag, or by `npm run check`. It is the only way to skip a check of a hook: `--no-verify` stays forbidden.

## The pipeline

| Stage | Check | Tool | Gate |
|---|---|---|---|
| pre-commit | secrets in the staged files | secretlint | zero findings |
| pre-commit | lint of the staged files | ESLint (`eslint.config.mjs`) | zero findings outside `eslint-suppressions.json` |
| pre-commit | format of the staged files, `companion/`'s too | `prettier --check` (`.prettierrc.json`, `.prettierignore`) | every file as Prettier writes it |
| pre-commit | licence header of the staged files | `scripts/hooks.ts` | every first-party file |
| pre-commit | file, function, class, params, nesting caps | `scripts/check-code-caps.ts` | every staged file within the caps, no exceptions |
| pre-commit | shell scripts and workflows, when staged and installed | shellcheck, actionlint | zero findings |
| commit-msg | message format | `.githooks/commit-msg` | as before |
| pre-commit, pre-push | a Node that `engines.node` accepts, found without a version manager: the PATH, then nvm, fnm, Volta, asdf, mise, nodenv, n and Homebrew | `.githooks/use-node`, `scripts/check-node.mjs` | the first one that fits goes first on the PATH; none found changes nothing |
| pre-push | the Node of `engines.node` (Node 24) | `scripts/hooks.ts`, `scripts/check-node.mjs` | stops before any check |
| pre-push | typecheck | `tsc` over every tsconfig | zero errors |
| pre-push | `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes` | `scripts/check-strict-types.ts` | ratchet, `.strict-types-baseline.json` |
| pre-push, unless `AXIBOARD_SKIP_SLOW_CHECKS=1` | lint of the whole tree | ESLint (`npm run lint`: two workers, as each holds about 5 GB of TypeScript programs; never `--concurrency auto`) | zero findings outside `eslint-suppressions.json` |
| pre-push | format of the whole tree, `companion/`'s too | `npm run format:check` (`npm run format` writes it) | every file as Prettier writes it |
| pre-push | unused files, exports, types, dependencies | Knip via `scripts/check-knip.ts` | zero findings, no baseline |
| pre-push | unused locals, private members and imports | `noUnusedLocals` in `tsconfig.base.json` (typecheck), and ESLint `no-unused-vars` | none: no new one |
| pre-push | import rules and cycles | dependency-cruiser (`.dependency-cruiser.cjs`) | zero new, `.dependency-cruiser-known-violations.json` |
| pre-push | code caps, secrets of the whole tree | as above | as above |
| pre-commit | lint of the staged files of `companion/` | its own ESLint (`companion/eslint.config.js`), when its packages are installed | zero findings |
| pre-push | typecheck and lint of `companion/`, when it or `shared/` changed and its packages are installed | `scripts/check-companion.ts` | zero errors, zero findings |
| pre-commit | lint of the staged files of `server/` | its own ESLint (`server/eslint.config.mjs`), when its packages are installed | zero findings, no suppression list |
| pre-push | typecheck, type coverage, lint, tests and coverage of `server/`, when it, `shared/`, the code of the engine (`src/main/`, `src/workers/`, `src/common/`) or what else its build takes from the root changed (`AXIBOARD_SKIP_SLOW_CHECKS=1`: typecheck and type coverage). Without its packages, or not on Linux, the hook writes `skip`, and fails when the push changes `server/` itself. Its lint keeps no cache: a result kept for a file outlives a change to a type it takes from another | `scripts/check-server.ts`, on the Node of `server/node-version.json` (`server/scripts/fetch-node.mjs`) | zero errors, zero findings; every file at 100% lines, branches, functions and types |
| by hand: `npm run check` | everything the pre-push hook runs: the static checks, `companion/`'s and `server/`'s too, the tests with coverage and the coverage gate | `scripts/hooks.ts`, `npm run test:coverage:node` and `npm run test:coverage:vitest`, side by side (node:test with V8 coverage, reported by c8; vitest), Jest in `companion/`, node:test in `server/` | all pass |
| release tag; by hand (`integration`); a pull request from outside (`fast`) | everything `npm run check` runs, plus the workflows | `.github/actions/checks`, actionlint | as above |
| the same | `companion/`: typecheck, lint, tests, known vulnerabilities, registry signatures | `.github/actions/companion-checks` | all pass; high and above; every signature valid |
| the same | `server/`: typecheck, type coverage, lint, tests with the coverage gate, known vulnerabilities, registry signatures | `.github/actions/server-checks` | as in the hooks; high and above; every signature valid |
| release tag; by hand (`integration`) | Axiboard Server is packed for x64 and arm64 and each package starts and stops with no display, on glibc 2.34 | `.github/actions/server-pack` (`server/scripts/pack.mjs`, `smoke.mjs`) | the packages are made; each draws its first screen, stops on SIGTERM and gives the terminal back |
| release tag | every method a phone has is in the terminal interface or has its reason not to be, and none is pending | `server/test/parity/`, with `AXIBOARD_RELEASE=1` | `pending.ts` is empty |
| the same | one version in the nine files that carry it | `scripts/version.mjs --check` | all the same |
| the same | coverage per file | c8 and `@vitest/coverage-v8`, `scripts/check-coverage.ts` | every file at 100% lines, branches and functions |
| the same | type coverage per tsconfig | type-coverage `--strict`, `scripts/check-type-coverage.ts` (each project in a process with a 4 GB heap: the renderer's takes more than the 2 GB default of a computer with 8 GB) | every project at 100% |
| release tag; a pull request from outside | CodeQL (also weekly on `main`), dependency review (a release: since the last one that was published) | `codeql.yml`, `dependency-review.yml` | the analysis runs; no new dependency of high severity or with a denied licence |
| release tag | known vulnerabilities, registry signatures | `npm audit --omit=dev`, `npm audit signatures` | high and above; every signature valid |
| release tag | security patterns | Semgrep (`npm run semgrep`, `.semgrepignore`) | no finding, in the whole repository: no baseline |
| release tag | JetBrains inspections | Qodana (`qodana.yaml`, release job only) | `failureConditions` of `qodana.yaml`: zero problems of any severity and 100% total coverage; no baseline (`.qodana-baseline.sarif.json` is empty on purpose); left out, with a warning, while there is no `QODANA_TOKEN` |
| release tag | mutation score of the renderer | StrykerJS (`npm run test:mutation`, `stryker.config.mjs`) | `thresholds.break` (85) |
| release tag | mutation testing of `shared/` | StrykerJS (`npm run test:mutation:shared`, `stryker.shared.config.mjs`, `testing/stryker/`) | `thresholds.break` (74) |
| release tag | the packed Linux app, end to end: smoke, memory leaks, visual snapshots | Playwright (`npm run test:e2e`, `playwright.config.ts`) | all pass |
| release tag | the five Apple signing secrets of the `macos-signing` environment | `scripts/apple-signing.sh check` (the `signing` job, first after the tag) | all five are there |
| release tag | the Windows signing: the six variables of the `windows-signing` environment, and Microsoft Entra ID takes the job | `scripts/windows-signing.mjs check` (the `signing-windows` job, after `signing`) | all six are there and the job's token is taken |
| release tag | one program signed on the Windows machine, and the publisher of the last release | `scripts/windows-signing.mjs trial` and `publisher` (the `signing-trial` job, after `signing-windows`) | signed and timestamped by the publisher; the last release is signed by it, or not signed |
| release tag | every program, installer and uninstaller of the Windows builds | `scripts/check-win-release.mjs`: `Get-AuthenticodeSignature`, the publisher of `app-update.yml` | validly signed with a timestamp; ours by the publisher |
| release tag | the Mac apps, the dmg and the apps in the zips | `scripts/check-mac-release.sh`: `codesign --verify --deep --strict`, `spctl -a -vv`, `xcrun stapler validate`, the team, the hardened runtime, the designated requirement | signed by the team, notarized, stapled |

A pull request from outside is a fork's or Dependabot's: it runs the suites of the apps it reaches (`.github/actions/scope`).

`companion/` (Axiboard Mobile and Axiboard Remote) joined the repository after these gates. The caps, the strict options, Knip, dependency-cruiser, the coverage, Semgrep and Qodana do not hold it yet; secrets, licence headers, CodeQL and the dependency review do, as for the rest.

`server/` (Axiboard Server) has its own typecheck (with both strict options, over all of `shared/` too), ESLint, type coverage and coverage gate, and the repository's gates hold it as well: the caps, Prettier, secrets, licence headers, Knip, dependency-cruiser (no file of `server/src/ui` or `server/src/views` reaches `src/main`, Electron or a child process), Semgrep, CodeQL, the dependency review and Qodana, which counts its coverage. Mutation testing does not hold it. Its build writes the third-party notices and the SBOM (`server/scripts/third-party-notices.mjs`) and stops on a licence that is not accepted; OpenTUI's native packages alone may carry the LGPL (the FFmpeg inside them), with its text and where the source is.

## The order of a release

`release.yml` is started by hand on a tag; pushing a tag starts nothing. `release.yml` is a chain: each job needs the one before it, so a failure skips everything that follows. The times are those of v1.16.1.

| Step | Job | Time |
|---|---|---|
| 1 | `tag`: the tag is on `main` and is the version the files carry | seconds |
| 2 | `signing`: the Apple secrets of the Mac builds are all there | seconds |
| 3 | `signing-windows`: the Windows builds can be signed | seconds |
| 4 | `signing-trial`: the Windows machine signs one program, and the publisher is the last release's (`windows-trial-up` powers the machine on first) | a few minutes |
| 5 | `qodana` | 16 min |
| 6 | `dependency-review` | seconds |
| 7 | `semgrep` | seconds |
| 8 | `codeql` | 3 min |
| 9 | `companion` | 2 min |
| 10 | `server-checks` | a few minutes |
| 11 | `check` | 10 min |
| 12 | `mutation-shared` | cold: about 2 h 30 min; with the results of an earlier run: under 30 min |
| 13 | `mutation` | cold: about 7 h; with the results of an earlier run: under 1 h |
| 14 | the builds, side by side, with the end-to-end tests of the Linux app; the Mac's are signed, sent to Apple and checked, and wait for its answer; Windows' are signed with Azure Artifact Signing and checked | 18 min, plus the notarization |
| 15 | the draft release | |

Qodana is the first of the gates because it is the strictest one (the quick checks before it only read the tag and the signing settings, and try the signing), mutation testing last because it is the longest (the shorter run, of `shared/`, first). Side by side, the gates would go on for hours after one had failed. A new gate goes in the chain, before `mutation-shared`. Every job of the chain on our Linux runners runs on `runner3`, the machine with the most cores; while it is off or busy, a release waits. When a job failed for a reason that is not in the code (a runner, the network), **Re-run failed jobs** starts again from it and keeps the ones that passed.

## Ratchets: 100% as the target, never less than today

The code was not written against these gates, so some of them start from a baseline of what was there the day they came, and only ever tighten:

- **New code meets the target.** A new file has no cap violation, no strict-option error, no lint finding.
- **Old code may not get worse.** A file in a baseline may not grow its count.
- **Improvements are locked in.** When a number gets better, the gate says so; run the update and commit the smaller baseline with the change:

| Baseline | Update |
|---|---|
| `.strict-types-baseline.json` | `npm run typecheck:strict -- --update-baseline` |
| `eslint-suppressions.json` | `npm run lint:prune` (ESLint fails until a fixed finding is pruned) |
| `.dependency-cruiser-known-violations.json` | `npm run deps:baseline`, only after fixing a cycle: it also records new ones |

No update ever adds a finding: the strict-types gate refuses to update while something is new or grown. A baseline is never raised by hand to make a change pass.

`scripts/check-strict-types.ts` counts an error once, by file, line, column and code, however many projects compile its file: a type import that brings a file into one project more adds no error to the code.

When `.strict-types-baseline.json` is empty, its two options move into `tsconfig.base.json` and `scripts/check-strict-types.ts` goes.

## Knip

Knip has no baseline: any finding fails, whatever its age (`scripts/check-knip.ts`). For each one:

- what nothing uses is deleted, with the tests that were for it alone;
- what only its own file uses loses its `export`;
- an export reached by a path Knip does not follow (a module passed as an object, a `require()` of a path built at run time) is made visible by naming it in an import, or says who reaches it: `/** @public <who and how>. */` on the export statement or the declaration;
- a dependency used where Knip cannot see it (a stylesheet, an address in a page, a config file, a program run by its path) is named in `ignoreDependencies` of `knip.json`.

## Coverage and type coverage

Neither has a baseline: every file is at 100% of its lines, branches and functions, and every tsconfig at 100% type coverage, in the pre-push hook, in CI and at the release. `server/` measures its own (`npm run test:coverage` in it: c8 over node:test, `server/.c8rc.json`, then `server/scripts/check-coverage.mjs`, which leaves out a file of types alone). Two things are not counted against a file, because they are not its code: the line esbuild adds to every module tsx loads (`0&&(module.exports={...})`, blanked by `testing/blank-export-annotation.cjs` before the module is compiled) and esbuild's helpers at the top of such a module (their branches at line 1, taken off a file that ran by `scripts/check-coverage.ts`). A test that runs esbuild's output of a TypeScript file in a `vm` context gives the script a name of its own (`test/shared-golden.test.js` adds `#shared-golden`): under the file's name, V8's coverage of code with no source map is laid over the lines of the TypeScript, which counted lines as covered that no test ran and made the numbers depend on the order of the processes.

The hooks run the two suites side by side; `npm run test:coverage`, which the release runs, one after the other, as the runner's memory is smaller. The node suite is measured in three steps (`npm run test:coverage:node`), and each keeps what the runner's memory can hold: the suite is about 2,500 processes, and V8 writes the coverage of each one as a raw file, 3.1 GB together (measured on Linux arm64, Node 24, on 2026-12-19).

1. `scripts/run-v8-coverage.mjs` runs the suite with `NODE_V8_COVERAGE` set to `coverage/node/tmp`, as `c8 <command>` would, but makes no report. c8's own report after the run was written over by the next step's and loaded every raw file at once: it ran the v1.18.0 release out of memory (Node's 4 GB heap, exit 134) after all 9,858 tests had passed.
2. `scripts/dedupe-v8-coverage.mjs` works on one raw file at a time. It takes out the scripts of Node itself (`node:...`) and of `node_modules`, about three quarters of the data and none of it a file of this repository, and then the other forms of a file (see its header). The raw files go from 3.1 GB to 0.9 GB.
3. `c8 report` makes the reports (`.c8rc.json`) from what is left.

Measured once, earlier and not repeated since, on Linux with Node 24 and a 4 GB heap, the largest process of the step: c8's report 4.3 GB of memory and out of memory before, 1.9 GB after; the dedupe 4.7 GB before (it parsed every raw file into one array, and could not have run either) and 0.5 GB after. The report now takes less than the biggest test process (3 GB), and the suite can about double before it is short of a 4 GB heap again. Under V8's coverage every jsdom window a golden scenario opens stays in memory until its process ends (about 75 MB each for that page: the coverage keeps what it saw of every function), so one process with the 32 scenarios of the Session Overview's panel ran out of Node's default heap: they are four files (`test/overview-panel-golden-N.test.js`, shared in `testing/golden/r18a/panel-suite.js`), and the chain runs to its end at Node's default heap of a computer with 8 GB (2.2 GB). A new kind of script that every process reports and no file of ours can be (Node's own, packages) goes into `isForeign` in the dedupe script. `c8 report --merge-async` would load one file at a time, but it merges the ranges step by step and counts 52 branches more than the merge of all at once: the numbers of the gate must not move with the way they are measured, so it is not used.

Coverage counts what is uncovered (lines, branches, functions of each file), not a percentage: V8 counts some branches only when the code around them ran in a given way, so a file's total moves a little between two runs of the same code while what is uncovered does not.

The gate runs in CI, on a runner whose home folder is empty, so a test must reach the same code on every computer: it never relies on what is in the real home folder (`~/.claude`, `~/.codex`, `~/.local/share/opencode`) or on two writes landing in the same clock tick. It sets `HOME`, `CODEX_HOME` or `XDG_DATA_HOME` to a folder of its own, or replaces what the clock or `fs.statSync` reports. To see what CI sees, run the coverage with an empty home: `env -i PATH="$PATH" HOME="$(mktemp -d)" CI=true npm run test:coverage`, then `npm run coverage:check`. When the gate fails in CI, the run keeps the summaries and the uncovered lines of each file (`coverage-final.json`) as the `coverage-reports` artifact.

A failure on a file the change did not touch is a test that reaches some code only by timing or because of the computer it runs on. Find the line in `coverage-final.json`, make the test that should reach it do so every time.

## What was considered and left out

| Tool | Why not |
|---|---|
| Node 26 and Yarn 4 with Corepack | The app runs on the Node 24 of Electron 43, and the database tests run under Electron as Node: the tooling stays on the same Node (`engines`, `.nvmrc`). Node 25 and later no longer ship Corepack, and Yarn would change the lockfile, CI, Dependabot and the docs for nothing two people need. |
| Biome (format) | Prettier formats the code (above): the app already carries it. |
| Biome (lint), `noExcessiveCognitiveComplexity` | ESLint already gates the same ground with type information; `sonarjs/cognitive-complexity` is the cognitive-complexity signal. Two linters report the same line twice. |
| FTA | A fourth complexity signal next to `complexity` (10), `sonarjs/cognitive-complexity` and the code caps, with no baseline: it would fail on today's code or need a cap set to today's worst file. |
| `noPropertyAccessFromIndexSignature` | Style only (`obj['x']` instead of `obj.x`), 5,090 edits, and it finds no bug that `noUncheckedIndexedAccess` does not. |
| eslint-plugin-security's `detect-object-injection`, `detect-non-literal-fs-filename` | A desktop app reads the paths and keys its user picks: these flag nearly every such line. The rest of the plugin is on. |
| trivy | Its three scanners repeat what is there: vulnerabilities (Dependabot, dependency review, `npm audit`), secrets (secretlint, GitHub secret scanning), misconfiguration (no Dockerfile or infrastructure code here). |
| memlab as a dependency | Every memlab package pulls the whole of puppeteer, which downloads a Chrome at each `npm ci`. The leak gate counts DOM nodes, listeners and heap through the DevTools protocol instead (`e2e/leaks.spec.ts`), and saves the heap snapshots memlab reads when it fails: `npx memlab find-leaks` runs it when needed. `vitest --logHeapUsage`, `--heap-prof` and `--cpu-prof` are for investigating, not gates. |
| `c8 report --merge-async` | It reads the raw coverage one file at a time, but merges the ranges of each step into the sum so far and finds 52 branches more than the merge of all at once (59,459 against 59,407 on the same raw files): the coverage gate counts branches. Pruning the raw files (above) brings the plain merge to 1.9 GB. |
| Vitest `coverage.thresholds: { 100: true }` | It holds each file to what the vitest suite alone covers, and a file is covered by the better of the node:test and vitest suites: `scripts/check-coverage.ts` checks the two together. |
| Stryker's command runner for the node:test suite | It would run the whole suite for every mutant. `shared/` has a test runner of its own (`testing/stryker/`). |
| The node:test files under vitest, through a stand-in for `node:test` | The stand-in would have to copy `t.mock`, subtests, hooks and each file's own process, and the files that replace Node's `require` would still differ. A Stryker test runner runs every file as the suite does, with no file rewritten. |

Snapshot testing needs no new tool: vitest's `toMatchSnapshot` and `toMatchInlineSnapshot` and the golden harness (`testing/golden/`) are there.

## Qodana

- **Where it runs.** Only in the release workflow, on a version tag. There is no local run.
- **The token.** The release workflow reads `QODANA_TOKEN` from Infisical, from the root folder `/` of the environment `INFISICAL_ENVIRONMENT` names, never from a GitHub secret: the Qodana job logs in with GitHub's OIDC token as an Infisical machine identity (OIDC Auth, issuer `https://token.actions.githubusercontent.com`, subject `repo:Axiumine@286713559/axiboard@1491868530:ref:refs/tags/v*`, GitHub's immutable form with the ids of the owner and of the repository, audience `https://github.com/Axiumine`, read access to the Axiboard project), named by the secret `INFISICAL_URL` and the variables `INFISICAL_IDENTITY_ID`, `INFISICAL_PROJECT_ID` and `INFISICAL_ENVIRONMENT` (and the secret `INFISICAL_CA_CERTS`, the CA certificate itself in PEM, when Infisical's certificate is from an own CA), of the organisation or of the repository. Every self-hosted runner the job can land on must reach Infisical. While they are not all set, the scan is left out with a warning (in the run and in its summary) and the release goes on, held by the other gates.
- **Zero and 100%.** `failureConditions` holds every severity at 0 (`any`, `critical`, `high`, `moderate`, `low`, `info`) and `testCoverageThresholds` at 100 (`total`, and `fresh` where Qodana runs in pull-request mode). Nothing is tolerated: the first scan (2026-12-15) found 1,474 problems, and they were fixed or left out in `qodana.yaml` with a reason each.
- **The empty baseline.** `.qodana-baseline.sarif.json` is a report with no results, and the release job passes it as `--baseline`. That is what keeps every finding NEW: without a baseline of its own, Qodana uses the one of the project in Qodana Cloud, which tolerates whatever that report held. Never put findings in it.
- **Coverage for Qodana.** Qodana reads `coverage/lcov.info`. `npm run test:coverage` writes one lcov report per suite (`coverage/node`, `coverage/vitest`) and `npm run coverage:lcov` (`scripts/merge-lcov.mjs`) merges them: a file in both is covered where either covers it. The release job measures before it reads the token (the install and the tests must not see `QODANA_TOKEN`).
- **ESLint.** Qodana's own ESLint inspection is off (`qodana.yaml`): it runs our ESLint config without `eslint-suppressions.json`, so it reported all 12,806 findings that the ESLint gate tolerates.

## End-to-end tests

`e2e/smoke.spec.ts` starts the real app and checks that it draws its shell, switches its sidebar tabs, opens the global settings and the Task Manager, quits with code 0 and starts again on the same data folder. Every test fails on an uncaught error or a console error in any window. Each launch gets a home, a data folder and XDG folders of its own, and a `PATH` of the system folders only, so nothing of the computer's (an agent CLI, a CBM binary) takes part.

- On the built app: `npm run bundle`, then `npm run test:e2e`. A Linux machine without a display: `xvfb-run -a npm run test:e2e`.
- On a packed app: `AXIBOARD_E2E_EXECUTABLE=dist/linux-unpacked/axiboard npm run test:e2e`. The release workflow runs it on the Linux app it packs.
- About 5 seconds for the six tests. The Stats tab is left out: it starts `claude`.

`e2e/leaks.spec.ts` opens and closes the Task Manager, the global settings and the sidebar tabs 12 times after 3 rounds of warm-up. After a forced garbage collection the window may keep at most 150 DOM nodes, 20 event listeners and 3 MB of heap more than before the 12 rounds; a screen that keeps what it drew grows by its whole size each round. When it fails, the test's output folder (`reports/e2e/results`, kept by the release as the `e2e-report` artifact) has three heap snapshots, and `npx memlab find-leaks --baseline baseline.heapsnapshot --target target.heapsnapshot --final final.heapsnapshot` tells what holds the leaked objects. Its first run found the global settings keeping every earlier settings page: the update-status listener, the Prompt Improver listener and the donation box's React root were never let go.

`e2e/visual.spec.ts` compares the sessions screen, the projects tab and two panes of the global settings with their pictures in `e2e/visual.spec.ts-snapshots/` (masked: the status bar, whose clock moves, and the sidebar's row with the memory in use and the version). Text is drawn with the computer's fonts, so the pictures hold on one machine only: the tests run where `AXIBOARD_VISUAL=1`, which the release sets on its Linux runner (GitHub's `ubuntu-24.04`). The pictures are made on that same runner by the **Visual baselines** workflow (Actions tab, `workflow_dispatch`): put the files of its `visual-baselines` artifact in `e2e/visual.spec.ts-snapshots/` and commit them. Run it again when a screen changes on purpose. The screens are listed in `e2e/visual-pictures.ts`: one with no picture fails, in the release and before it in `test/visual-pictures.test.js`.

## Mutation testing

`npm run test:mutation` (StrykerJS with its vitest runner) changes the renderer's code one mutant at a time and fails when the vitest suite misses more than `thresholds.break` allows.

- **Scope.** The whole renderer is about 100,000 mutants. `mutate` lists the folders: `ui`, `state`, `theme`, `views/knowledge` and `views/worktrees`, then the views `new-project`, `schedules`, `stopped-session`, `stats`, `plans`, `session-config-form`, `donate`, `star`, `dialogs`, `transcript`, `web`, `task-manager`, `commands`, `settings`, `actions` and `project-files`: about 39,000 mutants. `views/git-graph` (13,000 more) is left out, as a cold run with it would not end in time. Widen it one folder at a time and time the run.
- **Score.** 76.76% when the gate came, 86.77% at v1.28.1, about 88% with the 39,000 mutants; `break` is 85. Raise it when the score of a full run rises, never lower it.
- **Time.** A cold run with 16 test runners (`concurrency` in `stryker.config.mjs`) took 7 hours 7 minutes on `runner3` (24 cores), the dry run being 19 minutes of it. The release's job may take 12.
- **Only what changed.** Each run keeps `reports/stryker-incremental.json` as an artifact of the run (`stryker-incremental`, 30 days), and the next run, of a release or of Integration suite, on whatever tag or branch, takes the newest one (`testing/stryker/find-state.mts`; only of runs started by hand): it tests again the mutants of the code that changed and those whose tests changed. A run that is stopped keeps what it has tested. To test all again, delete the artifacts.
- **Before a tag.** Integration suite with its `mutation` input runs the same mutation testing, on the same runner (`.github/actions/mutation`, which the release uses too).
- **No TypeScript checker.** Its planning step grows faster than the number of mutants. Mutants that do not compile run like any other.
- The main process, the workers, the preload and the scripts are not mutation tested: about 162,000 mutants in `src/main` alone, about a day for a full run.

### `shared/`, with the node:test suite

`npm run test:mutation:shared` (`stryker.shared.config.mjs`) changes `shared/src` one mutant at a time and runs the node:test files that load it. Stryker has no runner for `node:test`; `testing/stryker/node-test-runner.mts` is one. A test is a file, run unchanged in a process of its own with the environment of `testing/run-node-tests.mjs`; the dry run records which mutants each file reaches, and a mutant runs those files, the ones named after its module first, until one fails.

- **Scope.** Every module of `shared/src` but the data of the built-in themes and their licences. The tests are the files of `test/` that load a module of `shared/src` by its path (111 when the gate came, the golden test of the shared modules among them). A module that only other tests reach shows as not covered.
- **Score.** 30,090 mutants. 74.24% in the first full run, 87.77% of the mutants that a test reaches; `break` is 74. Raise it when the score of a full run rises, never lower it.
- **Time.** The dry run takes 7 to 10 minutes. A cold run with 20 test runners (`concurrency` in `stryker.shared.config.mjs`) took 2 hours 34 minutes on `runner3`. The release's job may take 12.
- **In a release.** The `mutation-shared` job, before `mutation`, with incremental results of its own (`stryker-incremental-shared`), as the renderer's.

## Semgrep

`npm run semgrep` scans the whole repository, with a local semgrep or the `semgrep/semgrep` image pinned by digest. There is no baseline: any finding fails, whatever its age; one that is not a problem is accepted in the code with `// nosemgrep: <rule id> -- why`, so a review sees it. A new rule of the registry reads the old code too, and can stop a release on code nobody touched: Integration suite runs Semgrep, so it is found before the tag.
