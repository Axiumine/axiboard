# Contributing to Axiboard

1. Accept the [Contributor License Agreement](CLA.md): write the sentence it gives in a comment on your first pull request.
2. Start your branch from `dev` and open the pull request into `dev`. It is merged with "Squash and merge" once `fast` and CodeQL pass and a code owner has reviewed it.
3. Run `npm run typecheck` and `npm test` before you push. `npm ci` sets up the pre-push hook.
4. Commit messages look like `feat(scope): subject` (types `feat`, `fix`, `chore`, `docs`, `refactor`, `ci`; the scope is optional) and are at most 150 characters in all. The `commit-msg` hook checks it.
5. A change a user would notice adds a line under `## [Unreleased]` in [CHANGELOG.md](CHANGELOG.md).
6. Every new `.ts`, `.tsx`, `.js`, `.mjs`, `.mts` or `.cjs` file starts with the two licence lines of the other files (`test/license-headers.test.js` checks it).

`staging` and `main` change only through promotions made by the maintainers: do not open a pull request into them. The steps are in [docs/promotion.md](docs/promotion.md).

Axiboard is licensed under the GNU General Public License, version 3: see [LICENSE](LICENSE).
