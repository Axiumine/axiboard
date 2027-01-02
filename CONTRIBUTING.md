# Contributing to Axiboard

1. Accept the [Contributor License Agreement](CLA.md): write the sentence it gives in a comment on your first pull request.
2. Start your branch from `main` and open the pull request into `main`. It is merged with "Create a merge commit", so every commit of the branch must be signed. On a pull request from a fork `fast`, the dependency review and CodeQL run: a code owner merges it when they pass, after a review.
3. The pre-push hook, which `npm ci` sets up, runs the static checks alone. ESLint on the whole tree and the tests run on your pull request. `npm run check` runs everything on your computer first, if you want: it takes minutes and much memory.
4. Commit messages look like `feat(scope): subject` (types `feat`, `fix`, `chore`, `docs`, `refactor`, `ci`; the scope is optional) and are at most 150 characters in all. The `commit-msg` hook checks it.
5. A change a user would notice adds a line under `## [Unreleased]` in [CHANGELOG.md](CHANGELOG.md).
6. The phone app and Axiboard Remote are in `companion/`, with packages, tests and lint of their own: run `npm ci` and `npm run desktop:install` there, and `npm run check` in the root checks them too. A change of `shared/` reaches both apps.
7. Every new `.ts`, `.tsx`, `.js`, `.mjs`, `.mts` or `.cjs` file (in `companion/`, `.kt` and `.swift` too) starts with the two licence lines of the other files (`test/license-headers.test.js` checks it).

Axiboard is licensed under the GNU General Public License, version 3: see [LICENSE](LICENSE).
