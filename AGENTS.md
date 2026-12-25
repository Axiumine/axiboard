# Axiboard

A desktop app for running and managing coding-agent sessions (Claude Code, Codex, OpenCode) across projects. Electron, in TypeScript, its UI in React.

```
src/       the app: main/, workers/, preload/, common/, renderer/, built into out/ by npm run bundle
shared/    modules both apps use (@axiboard/shared): the desktop imports them directly
companion/ Axiboard Mobile (Android, iOS; Expo) and, in companion/desktop, Axiboard Remote (Windows, macOS, Linux)
test/      node:test suite
testing/   test helpers, the golden harness (testing/golden), the generated classic copies (testing/classic)
scripts/   build, packaging and maintenance scripts
templates/ the built-in project templates
docs/      guide.md: what the app does, and how to work on it
```

`companion/` is an app of its own, with its own packages (no npm workspace), tests and ESLint: before you work in it, read `companion/CLAUDE.md` and `companion/AGENTS.md`. The rules below on branches, commits, licence headers and releases hold there too.

- `main` is the only branch and the default one, where all work is committed (see Branches). A release tags `vX.Y.Z` on `main` only; Axiboard, Axiboard Mobile and Axiboard Remote carry one version and are released together, by one tag: `npm run version:set -- X.Y.Z` writes it in the seven files that hold it (`scripts/version.mjs`), and a release stops when they do not agree.

## Branches

`main` is the only long-lived branch.

- All work lands on `main`. A feature branch starts from `main`, and every pull request goes into `main`, merged with "Create a merge commit" (`gh pr merge --merge`), never with "Squash and merge" or a rebase: the Git graph then shows where each branch joins `main`. There is no `dev`, no `staging` and no promotion.
- Checks: a pull request of ours into `main` waits for none, and neither does a merge. **A tag goes through the gates one at a time, and the first that fails stops everything after it.** `release.yml`, on a `vX.Y.Z` tag, checks the tag, then runs Qodana, the dependency review, Semgrep, CodeQL, the checks of `companion/`, the checks of `.github/actions/checks` (with the tests, coverage, type coverage and the npm audit) and, last because it takes about two hours, mutation testing; only then the builds, with the end-to-end tests of the packed app, and the draft release, the only thing that can be published. A new gate goes in that chain (`needs`), never beside it. When one fails, fix it on `main` and tag the next version: a tag never moves. `docs/quality-gates.md` has the whole pipeline.
- Before a tag, `npm run check` runs the static checks and the tests on the computer, and **Integration suite** (Actions tab, on `main`) what CI measures too, coverage first: a gate that would stop the release is found before the tag.
- A pull request from outside, a fork's or Dependabot's, runs `fast`, `dependency-review` and CodeQL; one that touches only Markdown files in the root and in `docs/` skips the steps of `fast` and CodeQL, and `fast` runs only the suites of the apps it reaches, `companion` for `companion/` (`.github/actions/scope`).
- CI runs on the organisation's private runners: every job on `runs-on: [self-hosted, Linux, X64]`, the jobs that run Docker (`.github/actions/checks` runs actionlint in a container, Qodana, Semgrep) and mutation testing included, but CodeQL on the runners labelled `codeql` (`[codeql]`), with a fork's pull request on a GitHub-hosted one; on a GitHub-hosted runner only where that is strictly required, and the `runs-on` says why in a comment: a pull request from a fork (code from outside never runs on our machines), the run that starts the night's release (`nightly-release.yml`, on time whatever our runners do), the tag check of a release (a wrong tag is known at once, and our runners can be busy for hours) and the check of its Apple signing secrets (they never land on a machine that other jobs use), the macOS and Windows release builds, the Linux one (it needs the glibc 2.34 of Ubuntu 24.04), the Android app's (its signing key stays off our runners) and Axiboard Remote's, the last job of the release (it cannot be tried without a tag) and Scorecard. The runners carry no Node: `actions/setup-node` installs Node 24 into their tool cache.
- Tests run with `TZ=UTC` and an English locale, whatever the computer is set to (`testing/test-locale.mjs`, used by `testing/run-node-tests.mjs` and `vitest.config.mts`).
- Every action of a workflow is pinned to a commit, with its version in a comment (`uses: owner/action@<sha> # vX.Y.Z`); Dependabot raises the pin. `SECURITY.md` says how to report a vulnerability (GitHub private vulnerability reporting).
- Every commit on `main` must be signed and verified. A merge made on GitHub is signed by GitHub, and it brings every commit of the branch to `main`; a commit made here is signed by `commit.gpgsign` (an SSH key of the committer, registered on GitHub). Never turn it off for a commit.
- The last job of `release.yml` attests the build provenance of every release file (`actions/attest`: SLSA, Sigstore); do not publish a release made by hand.
- A change that a user or a packager would notice gets a line under `## [Unreleased]` in `CHANGELOG.md` (Keep a Changelog: Added, Changed, Deprecated, Removed, Fixed, Security), in the pull request that makes it. A release moves those lines under its version and date.
- Tags `vX.Y.Z` only on `main` (`release.yml` stops any other). Production installs and README install lines follow `main` or a release tag.
- Pushing a release tag starts nothing: `nightly-release.yml` runs `release.yml` on the latest tag at 03:00 Europe/Rome, unless it is already built or being built; `gh workflow run release.yml --ref vX.Y.Z` releases at once, by hand.
- `mobile-play.yml` puts the latest tag on the internal testing track of Google Play at 04:00 Europe/Rome, only when the version on the store is older and `release.yml` passed on the tag (`companion/docs/releasing.md`).
- Whoever pushes a release tag watches `release.yml` to its end, fixes what fails, tags the next version, and is done only when the release is published with all its files.

## Rules

- This repository is public. Never commit tailnet addresses, hostnames, tokens, pairing codes, real project names, paths of a real machine or other personal data, in code, tests or docs.
- The logic of the app is proven and covered by its tests: move it and connect it differently, but keep its behaviour unless a change asks for it, and keep `test` passing.
- `shared/` is in both apps, and there is one copy of it. The pre-push hook (`.githooks/pre-push`, set up by `npm install`) runs the typecheck and the lint of `companion/` when `shared/` or `companion/` changes, and `npm run check` its tests too, when its packages are installed (`npm ci` and `npm run desktop:install` in `companion/`). Keep the remote API (`src/main/remote-api.ts`, `shared/src/remote/`) and the protocol version checked in the `hello` handshake (`shared/src/remote-protocol.ts`, `PROTOCOL_VERSION`) in step with the phone app: an installed phone must keep working with a newer desktop.
- `testing/classic/*.js` (except `pages.js`) are generated from `shared/src` by `testing/build-classic.mjs` for the tests that still run the shared modules as classic scripts; they are not committed. `npm test`, vitest and `npm run typecheck` make them first.
- Every first-party `.ts`, `.tsx`, `.js`, `.mjs`, `.mts` and `.cjs` file in `src`, `shared/src`, `scripts`, `test`, `testing` and `companion`, and every `.kt` and `.swift` file of `companion`, starts with `// SPDX-License-Identifier: GPL-3.0-only` and `// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni` (after a `#!` line or Jest's `/** @jest-environment node */`, if any). A new file gets them too: `test/license-headers.test.js` checks it. Generated files, `test/fixtures`, CSS and HTML do not carry them.
- Commit messages follow `.githooks/commit-msg`: `<type>(<scope>): <subject>` with type `feat|fix|chore|docs|refactor|ci` and the scope optional, whoever writes it: there is no other form, and a message marks no author (no robot emoji, no attribution trailer or credit line; the hook lists the banned words). The whole message is at most 150 characters. Merge and revert commits skip the format. Never `--no-verify`.
- Some names are data or protocol values that other programs or the phone read: the `~/.axiboard` data folder and `AXIBOARD_DATA_DIR`, the `~/Axiboard` projects folder, `axiboard.db`, the `'axiboard'` worktree kind, `usage.axiboard`, the `<!-- axiboard:managed -->` block in project files, the `# axiboard:managed start` … `# axiboard:managed end` block of a folder's `.cbmignore` and of a project folder's `.gitignore`, `.axiboard-git-graph.json`, the `.axiboard-backup/` folder of a project (the plan files moved into the database, with a README), the `axiboard` MCP server and its `read_plan` and `update_plan` tools and its `AXIBOARD_MCP_TOKEN` variables, the `/mcp` address of the apps outside Axiboard with their `axb_` tokens, `external_*` tables, `externalApps` setting and `client:<id>` ids (`src/main/external`, `shared/src/client-id.ts`), the `AXIBOARD_*` variables of a session, the `axiboard://` pairing links, and the software factory's `<data folder>/factory/jobs` and `<data folder>/factory/worktrees` folders, its `<data folder>/factory/openrouter-models.json` list, the `factoryOpenrouterKey` setting that holds the OpenRouter key encrypted, its `factory_*` tables, its `job/<id>` branches and its `factory-changed` event and phone methods (`docs/software-factory.md`). Change one only on purpose, with what reads it.
- Run the app against a data folder of its own, never the real one: `npm run electron-dev` (it sets `AXIBOARD_DATA_DIR=~/.axiboard-dev`, which also keeps it apart from an installed Axiboard, and moves the phone access to port 47210).
- The `overrides` of `package.json` hold fixed versions of what the build tools and OpenUI pull in (security advisories); drop each when its parent asks for a fixed version itself (electron-builder 27 does for most). `temp` gets a `rimraf` it cannot call: only the Squirrel Windows target uses it, and the app builds NSIS only.
- Every build carries herdr-core, which keeps sessions running when the app quits (`scripts/after-pack-herdr.js`, pinned in `HC_VERSION`), but the one for Windows on Arm, which herdr-core has no build for. On Windows it comes with the ConPTY it loads from beside it (`bin/conpty/`). The one in the app runs from a copy in the app's data folder (`hc-engine.ts`, `locateHc`), so an installer can replace the app while sessions run. A herdr-core installed on the computer still comes first (on Windows, in `%LOCALAPPDATA%\Programs\herdr-core`); the one in the app is the fallback.
- Every build, Windows too, carries the GitHub CLI for the Git tab's Pull Requests and Actions views (`scripts/after-pack-gh.js`, pinned in `GH_VERSION`, with its licence as `bin/gh.LICENSE`). A gh installed on the computer still comes first (`pull-requests.ts`, `locateGh`); the one in the app is the fallback, and it reads the same login.
- Every build, Windows too, also carries the GitLab CLI for GitLab's views (`scripts/after-pack-glab.js`, pinned in `GLAB_VERSION`, with its licence as `bin/glab.LICENSE`; `AXIBOARD_SKIP_GLAB=1` builds without it). A glab installed on the computer comes first (`src/main/gitlab/glab.ts`, `locateGlab`); the one in the app is the fallback, and it reads the same login. Axiboard never reads or stores a GitLab token: glab keeps the login.
- The macOS and Linux builds carry git-mq, the program of the merge queue (`scripts/after-pack-git-mq.js`, with its licence as `bin/git-mq.LICENSE`); Windows carries none. git-mq publishes no programs, so a build compiles it with cargo (a static musl one for Linux; `rustup target add <triple>` once for a target the computer lacks) from the commit of `GIT_MQ_REV` (`src/main/merge-queue/git-mq-program.ts`, the only place that names it, and the entry in `default-installers.json` says the same) and the packages of `scripts/git-mq/Cargo.lock`. A build that cannot stops; `AXIBOARD_SKIP_GIT_MQ=1` builds without it. The app runs its own copy before an installed one (`git-mq --version` cannot tell one commit from another), from `<data folder>/bin/git-mq`, where it copies it so that the hooks it writes in a repository, which name it, outlive the app's folder; `AXIBOARD_GIT_MQ` names another on purpose. To update it, in a commit of its own: change `GIT_MQ_REV` and the installer entry, run `node scripts/git-mq-licenses.js --update-lock` (it writes the lock file and `scripts/git-mq/crates.json`, the crates' licences for the notices and the SBOM, and stops on a licence that is not accepted), record the fixtures of the merge queue tests again where the JSON changed, run `AXIBOARD_TEST_GIT_MQ=1 node testing/run-node-tests.mjs test/merge-queue-real.test.js` against the new commit, and check the Rust version `release.yml` pins (`RUST_VERSION`) can build it.
- The app updates itself from the releases (`src/main/app-updates.ts`, electron-updater): it looks for a new version by itself, and downloads and installs only when asked. macOS takes a release only when it is signed as the installed one: with the Apple Developer ID of the team `TEAM` in `scripts/sign-mac.mjs` (its certificate and the App Store Connect key that notarizes are secrets of the `macos-signing` environment, never in the repository; `docs/guide.md` has the five), picked by its team and not by one certificate, so a renewed one changes nothing. 1.20.1 is the first published version that accepts a Developer ID update (its designated requirement also names the team): a Mac on it updates by itself, and a Mac on 1.20.0 (only builds made by hand) or on 1.19.0 or older, signed with the old certificate of Axiboard's own, installs the first Developer ID version by hand once. A release is notarized, and `scripts/check-mac-release.sh` checks the signature, the ticket and the team before the draft release; `AXIBOARD_RELEASE_BUILD=1` marks only the builds that have the Developer ID. A release carries its `latest*.yml` and `.blockmap` files, checked by `scripts/check-update-feed.mjs`; never replace a file of a published release.
- Every build carries the licences of what is in it, in `resources/licenses` (`scripts/after-pack-licenses.js`; Settings › About & licenses shows them), or it stops. `LICENSE` is the product's licence (GPL-3.0-only): keep its copyright notices and the MIT notice at its end as they are. `npm run bundle` writes the third-party notices and the SBOM (`scripts/third-party-notices.js`), and stops on a licence that is not accepted there or a package without its text. Code or icons copied from another project go in `scripts/third-party-extra.js`, with their licence.
- The activity index (`src/main/activity`, `docs/guide.md` › Activity) keeps what describes an action and never what a tool answered: a new column that holds an answer, or a target that is not masked (`redact.ts`), needs a reason and a decision. It reads the transcripts in the indexing worker, a turn at a time after the lists of sessions (`scan.ts`). Its prices (`pricing.ts`) are copied by hand from the two pages named there: read them again before a release, and change `PRICES_READ` with them. A change to what is read from the transcripts raises `READ_AS` (`sources.ts`). A scheduled task whose prompt is `/review-sessions` is a review (`scheduled-review.ts`): only the user may make one, as it may read what the session that asks may not.
- The database is looked after in `src/main/maintenance` (compacting, a project's old data, what goes with a project that is deleted); its long work is a job of the indexing worker (`jobs.ts`), never of the main process. What the database or the data folder holds of a project goes with it: a new table with a `projectId` is deleted in `db.ts` or in `project-data.ts`, and `test/maintenance-project.test.js` checks every such table. `VACUUM` may give new rowids to a table with no `INTEGER PRIMARY KEY`: use them for the order of the rows only.
- The Node Knowledge tab runs codebase-memory-mcp (CBM), which is not in the build: the app uses the one installed on the computer (the agents' own, `src/main/cbm-locator.ts`), because every active CBM process must be one build over one cache (never set `CBM_CACHE_DIR` in tests). When there is none, it downloads the release pinned in `CBM_VERSION`. Check https://github.com/DeusData/codebase-memory-mcp/releases/latest before a release and update `CBM_VERSION` (and `MIN_VERSION` when the app needs the new one) in a commit of its own. `AXIBOARD_TEST_CBM=1 node testing/run-node-tests.mjs test/knowledge-real.test.js` runs the service against the real one. A file is in one graph: the project folder and every attached folder are graphs of their own, and a folder inside another with a graph of its own is left out of the graph around it through that block of its `.cbmignore` (`knowledge.ts`, `reconcileExclusions`). The app's own CBM session starts in the home folder, which CBM never indexes (with `auto_index` on, CBM reads the folder a session starts in).
- Whenever you work on this repository, and before every release, check the pinned programs: https://releases.herdr.dev/core/latest.json for herdr-core, https://github.com/cli/cli/releases/latest (or `gh release view --repo cli/cli`) for gh, https://gitlab.com/gitlab-org/cli/-/releases for glab, and https://github.com/stefanpenner/git-mq/commits for git-mq (no releases: a new commit is taken on purpose, as above). Every build also says when one is newer, as a warning in GitHub Actions (not for git-mq). Update each in a commit of its own, apart from the work it comes with: `HC_VERSION` (then check that the new app picks up the sessions an older herdr-core kept running before you release it), `GH_VERSION` or `GLAB_VERSION` (then run `npm test` and a build that packs it).

## Test packages

A package built to try a change (a branch that is not on `main` yet) and installed on a computer that has the production app must sit beside it and never touch its data. Every test package:

- uses the icon with the yellow background: `build/icon-test.png` and `build/icons-test/`, which `npm run generate-icons` draws from `build/icon-source.svg` beside the production ones;
- adds `-test` to the executable name (`axiboard-test`), and to the rest of its identity: product name `Axiboard-Test`, package name `axiboard-test`, app id `com.axiumine.axiboard.test`, so a deb installs in `/opt/Axiboard-Test` and shares no file with the production package; its version is `<next version>-test.<n>` (a deb: `1.4.2~test.1`, newer than the installed 1.4.1 and older than the real 1.4.2);
- has paths of its own: an executable whose name ends in `-test` gets the data folder `~/.axiboard-test` (the database, the Electron profile with its single-instance lock, the phone access on port 47210 and the herdr-core session, as `AXIBOARD_DATA_DIR` does) and the projects folder `~/Axiboard-test` (`src/main/test-package.ts`). Never point it at `~/.axiboard` or `~/Axiboard`. It still shares the agents' own folders, such as `~/.claude`.

Build one from the branch with (`npm run bundle` first):

```bash
npx electron-builder --linux deb \
  --config.extraMetadata.version=1.4.2-test.1 --config.extraMetadata.name=axiboard-test --config.extraMetadata.productName=Axiboard-Test \
  --config.productName=Axiboard-Test --config.appId=com.axiumine.axiboard.test \
  --config.linux.executableName=axiboard-test --config.deb.packageName=axiboard-test \
  --config.linux.icon=build/icons-test '--config.linux.artifactName=Axiboard-Test-${version}-${arch}.${ext}'
```

It writes `dist/Axiboard-Test-1.4.2-test.1-amd64.deb`. Test packages are never released or attached to a release.

## The code

```
src/main      main process (index.ts boots it; app-paths.ts finds every page, preload, worker and the agents' guard in out/)
src/workers   worker threads (index-sessions, read-conversation, read-transcripts, scan-projects, search-files, search-messages)
src/preload   the preload of every window: window.api
src/common    modules main and the renderer both load (ipc/, project-icon, schedule-time...)
src/renderer  the UI: <page>.html, islands/ (one entry per page), app/ (shell, nav, keymap, mount.tsx),
              views/<area>/, ui/ (dialogs, menus, popovers, overlay helpers), state/, theme/,
              terminal/ (xterm), editor/ (CodeMirror), pptx-preview/, legacy/ (CSS and images only)
```

`npm run bundle` builds `out/`: main, workers and preload with esbuild (`scripts/build-main.mjs`), the pages with Vite (`vite.config.mts`, run by `scripts/build-renderer.mjs`, which also builds `theme-boot.js` and `project-icon.js`), the PPTX preview as an esbuild IIFE (`bundle:pptx`), then the third-party notices. `src/renderer/README.md` describes the renderer area by area.

TypeScript:

- Everything in `src` and `shared/src` is TypeScript, `strict` (`tsconfig.base.json`, one config per part: `tsconfig.json` for main and workers, `tsconfig.common.json`, `tsconfig.preload.json`, `tsconfig.renderer.json`, `tsconfig.scripts.json`, and `shared/tsconfig.json`). JavaScript stays only where tools load it as such: `agent-guard.js`, the build scripts in `scripts`, the test helpers in `testing` and the tests in `test` (`allowJs` is on in `tsconfig.scripts.json` only). Never bring a converted file back as `.js`.
- Relative imports only (no path aliases), `import type` for types (`verbatimModuleSyntax`), no syntax that emits code (`erasableSyntaxOnly`: no enums, no namespaces). A lazy `require()` stays lazy, and a Node built-in that tests replace is read at call time.
- A shared module keeps one rule: its exports are a single `export { a, b as c };` statement, and a module it needs is imported as `import * as Name from './name'` or `import { a } from './name'` (`testing/build-classic.mjs` relies on it). It uses nothing from Node or the DOM: the phone runs it too.

React (the renderer):

- Every view is a live React root: `mountIsland` (`src/renderer/app/mount.tsx`), with `sync: true` where a caller reads the DOM right after. Never `innerHTML`, never DOM built by hand, never `renderToStaticMarkup` into the page.
- Imperative code only hosts what React cannot render: xterm, CodeMirror, `<webview>` and iframes, each wrapped in a component. Terminals are placed with `<TerminalSlot>` and the `TerminalRegistry` (`src/renderer/terminal/`), never by moving their nodes.
- Subscribe to `window.api.on*` through `useIpcEvent` (`src/renderer/state/useIpcEvent.ts`). Keyboard shortcuts go through the KeymapService (`src/renderer/app/keymap/keymap.ts`). Menus, popovers and dialogs open through the overlay helpers (`src/renderer/ui/overlay-target.ts`), so they land in the window the user is in when the sidebar is detached.
- Keep the CSS class names, ids and attributes the stylesheets and tests use; colours come from the palette's CSS variables (`src/renderer/legacy/palette.css`, the `--axc-*` ones generated by `scripts/css-vars/`).
- Imports, not globals: no module under `src/renderer` puts a function or a value on `window` by name or reads one by name (`test/renderer-no-page-globals.test.js` keeps it so). `window` holds only the preload's `api`, `__ax`, the head script's theme objects (`AppTheme`, `AppThemes`, `AccentColor`, `AppFont`) and the detached sidebar's `sidebarBridge`; the editor, marked and DOMPurify are reached through `src/renderer/app/page-vendors.ts`. Tests that still drive a page by global names get them from `testing/page-names/`.
- `window.__ax` (`src/renderer/state/bridge.ts`) is for development and end-to-end tests only: the run-desktop skill and the boot check read the main window's state through `__ax.dev` (`src/renderer/app/dev-bridge.ts`); the app's modules never talk to each other through it.
- Decisions: there is no fallback to an old UI. Escape reaches every open dialog, each through its own listener: the KeymapService's Escape stack (`pushEscapeLayer`) is not in use.

Tests: `node:test` with tsx for `test/**/*.test.js` (`testing/run-node-tests.mjs`; modules are found through `testing/paths.js`), vitest with jsdom for `src/renderer/**/*.test.tsx` (`vitest.config.mts`). A React view that replaced an older one is pinned by the golden harness (`testing/golden/`, see its README): the same normalized HTML and the same `window.api` calls for the same input.

## Commands

```bash
npm ci               # the packages (Node 24, 24.23.0 or newer: scripts/check-node.mjs stops any other), and the hooks (core.hooksPath = .githooks)
npm test             # the node:test suite (with tsx), then vitest
npm run typecheck    # tsc over each tsconfig, shared/ included
npm run check        # what the pre-push hook runs: the static checks of the whole tree, then the tests with coverage and the coverage gate
npm run lint         # ESLint, zero findings outside eslint-suppressions.json
npm run test:coverage && npm run coverage:check  # coverage per file (Linux): every file at 100%
npm run bundle       # builds out/
npm run electron-dev # builds, then runs the app with ~/.axiboard-dev
```

One node:test file: `node testing/run-node-tests.mjs test/<name>.test.js`; one vitest file: `npx vitest run <path>`. In zsh, quote a glob that may match nothing, or the runner gets no file and runs everything.

The app runs from `out/`. `agent-guard.js` stays at the root of the app forever: the hooks of sessions that outlive an update call that path. `btw-hook.js` stays there too, and does nothing: earlier versions could add a hook calling it to the user's `~/.claude/settings.json`; the installed app takes that hook out at its start (`claude-hook-settings.ts`), and a session opened before still calls the file.

Releases: the latest `vX.Y.Z` tag that matches `package.json` is built at 03:00 Europe/Rome (`.github/workflows/nightly-release.yml`): macOS, Windows and Linux on GitHub Actions into a draft release (`.github/workflows/release.yml`).

Run `npm run check` (the typecheck, the gates and the tests) before declaring a task done.

## Quality gates

The hooks (`.githooks/pre-commit`, `.githooks/pre-push`, through `scripts/hooks.ts`) and the release run the gates of `docs/quality-gates.md`. The pre-commit hook takes seconds and runs no test. The pre-push hook takes minutes: the static checks, then the two test suites with coverage side by side, then the coverage gate; what fails stops the push. The release of a tag runs them all again, and a pull request of ours waits for none. Where ESLint on the whole tree and the tests with coverage are too heavy for the computer, `AXIBOARD_SKIP_SLOW_CHECKS=1` in the environment leaves them out of the pre-push hook, and only there; never `--no-verify`.

- Every file is at 100% lines, branches and functions, and every tsconfig at 100% type coverage: neither has a baseline.
- New code meets the target: no ESLint finding, no code-cap violation (file 500 lines, function 50, class 300, 4 params, 4 levels of nesting), no error under `noUncheckedIndexedAccess` and `exactOptionalPropertyTypes`, no Knip finding, no new import cycle.
- Code that was there before the gates is held by a baseline (`.code-caps-baseline.json`, `.strict-types-baseline.json`, `.knip-baseline.json`, `eslint-suppressions.json`, `.dependency-cruiser-known-violations.json`): it may not get worse, and an improvement is locked in with the update command `docs/quality-gates.md` lists, in the same pull request. Never add an entry to a baseline or raise a count to make a change pass; never add an `eslint-disable` without the reason in the same comment.
